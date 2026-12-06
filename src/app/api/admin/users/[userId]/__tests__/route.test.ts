/**
 * Suppression d'un compte par un admin du site (auth et Prisma mockés).
 */
jest.mock("@/lib/api-auth", () => ({ requireApiAdmin: jest.fn() }));
jest.mock("@/lib/prisma", () => {
  const tx = {
    user: { findUnique: jest.fn(), delete: jest.fn() },
    team: { findMany: jest.fn() },
  };
  return { prisma: { tx, $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)) } };
});
jest.mock("@/lib/api-errors", () => ({
  apiError: jest.fn(async (key: string, status: number, options?: { values?: object }) =>
    Response.json({ error: key, values: options?.values }, { status })
  ),
}));

import { Prisma } from "@prisma/client";
import { requireApiAdmin } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { DELETE } from "../route";

type TxMock = {
  user: { findUnique: jest.Mock; delete: jest.Mock };
  team: { findMany: jest.Mock };
};

const mockedAuth = requireApiAdmin as jest.Mock;
const mockedPrisma = prisma as unknown as { tx: TxMock; $transaction: jest.Mock };
const tx = mockedPrisma.tx;

function admin(id = "admin") {
  return { ok: true, session: { user: { id } }, profile: { isAdmin: true } };
}

function ownedTeams(...ownerCounts: number[]) {
  return ownerCounts.map((count) => ({ _count: { members: count } }));
}

function call(userId: string) {
  return DELETE(new Request(`http://localhost/api/admin/users/${userId}`, { method: "DELETE" }), {
    params: Promise.resolve({ userId }),
  });
}

describe("DELETE /api/admin/users/:userId", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAuth.mockResolvedValue(admin());
    tx.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
    }));
    tx.team.findMany.mockResolvedValue([]);
  });

  it("renvoie la réponse d'erreur d'auth si l'appelant n'est pas admin", async () => {
    mockedAuth.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) });

    expect((await call("u1")).status).toBe(403);
    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("404 si l'utilisateur n'existe pas", async () => {
    tx.user.findUnique.mockResolvedValue(null);

    const response = await call("missing");

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "userNotFound" });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it("refuse la suppression de son propre compte", async () => {
    const response = await call("admin");

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "cannotDeleteSelf" });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it("refuse si l'utilisateur est l'unique OWNER d'équipes, avec leur nombre", async () => {
    tx.team.findMany.mockResolvedValue(ownedTeams(1, 2, 1));

    const response = await call("u1");

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "userLastOwner", values: { count: 2 } });
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it("supprime un utilisateur co-propriétaire de ses équipes", async () => {
    tx.team.findMany.mockResolvedValue(ownedTeams(2));

    const response = await call("u1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: "u1" } });
    expect(mockedPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });

  it("409 en cas de conflit de transaction sérialisable", async () => {
    mockedPrisma.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" })
    );

    const response = await call("u1");

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "concurrentUpdate" });
  });
});
