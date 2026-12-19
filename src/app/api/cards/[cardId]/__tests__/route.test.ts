/**
 * Lancement / fin d'une partie (auth, autorisations et Prisma mockés).
 */
jest.mock("@/lib/api-auth", () => ({ requireApiAccountReady: jest.fn() }));
jest.mock("@/lib/authz", () => ({ getCardIfMember: jest.fn(), getTeamActor: jest.fn() }));
jest.mock("@/lib/realtime", () => ({ emitGameUpdated: jest.fn() }));
jest.mock("@/lib/prisma", () => {
  const tx = {
    bingoCard: { findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
  };
  return {
    prisma: {
      tx,
      bingoCard: { findUnique: jest.fn() },
      $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
jest.mock("@/lib/api-errors", () => ({
  apiError: jest.fn(async (key: string, status: number) =>
    Response.json({ error: key }, { status })
  ),
}));

import { Prisma } from "@prisma/client";
import { requireApiAccountReady } from "@/lib/api-auth";
import { getTeamActor } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { emitGameUpdated } from "@/lib/realtime";
import { PATCH } from "../route";

type PrismaMock = {
  tx: { bingoCard: { findMany: jest.Mock; updateMany: jest.Mock; update: jest.Mock } };
  bingoCard: { findUnique: jest.Mock };
  $transaction: jest.Mock;
};

const mockedAuth = requireApiAccountReady as jest.Mock;
const mockedActor = getTeamActor as jest.Mock;
const mockedPrisma = prisma as unknown as PrismaMock;
const tx = mockedPrisma.tx;
const mockedEmit = emitGameUpdated as jest.Mock;

const playedAt = new Date("2026-01-01T10:00:00.000Z");

function call(cardId: string, body: unknown) {
  const req = new Request(`http://localhost/api/cards/${cardId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(req, { params: Promise.resolve({ cardId }) });
}

describe("PATCH /api/cards/:cardId", () => {
  beforeEach(() => {
    mockedAuth.mockResolvedValue({
      ok: true,
      session: { user: { id: "u1", name: "Alice", email: "alice@example.com" } },
      profile: { isAdmin: false },
    });
    mockedPrisma.bingoCard.findUnique.mockResolvedValue({ teamId: "t1" });
    mockedActor.mockResolvedValue({ userId: "u1", role: "MEMBER", isSiteAdmin: false });
    tx.bingoCard.findMany.mockResolvedValue([]);
    tx.bingoCard.update.mockImplementation(
      async ({ where, data }: { where: { id: string }; data: { isActive: boolean; playedAt?: Date } }) => ({
        id: where.id,
        isActive: data.isActive,
        playedAt: data.playedAt ?? playedAt,
      })
    );
  });

  it("404 si la grille n'existe pas", async () => {
    mockedPrisma.bingoCard.findUnique.mockResolvedValue(null);
    expect((await call("missing", { isActive: true })).status).toBe(404);
  });

  it("404 si l'utilisateur n'est ni membre ni admin du site", async () => {
    mockedActor.mockResolvedValue(null);
    expect((await call("c1", { isActive: true })).status).toBe(404);
    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("400 si le corps est invalide", async () => {
    expect((await call("c1", { isActive: "yes" })).status).toBe(400);
  });

  it("lance la partie, termine la précédente et diffuse aux deux grilles", async () => {
    tx.bingoCard.findMany.mockResolvedValue([{ id: "c0", playedAt }]);

    const res = await call("c1", { isActive: true });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(tx.bingoCard.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { teamId: "t1", isActive: true, id: { not: "c1" } } })
    );
    expect(tx.bingoCard.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["c0"] } },
      data: { isActive: false },
    });
    expect(tx.bingoCard.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isActive: true, playedAt: expect.any(Date) } })
    );
    expect(body).toMatchObject({ id: "c1", isActive: true, endedCardIds: ["c0"] });
    expect(mockedEmit).toHaveBeenCalledWith("c1", expect.objectContaining({ isActive: true, userName: "Alice" }));
    expect(mockedEmit).toHaveBeenCalledWith("c0", {
      isActive: false,
      playedAt: playedAt.toISOString(),
      userName: "Alice",
    });
  });

  it("termine la partie sans toucher aux autres grilles ni à playedAt", async () => {
    const res = await call("c1", { isActive: false });

    expect(res.status).toBe(200);
    expect(tx.bingoCard.findMany).not.toHaveBeenCalled();
    expect(tx.bingoCard.updateMany).not.toHaveBeenCalled();
    expect(tx.bingoCard.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isActive: false, playedAt: undefined } })
    );
    expect(await res.json()).toMatchObject({ isActive: false, endedCardIds: [] });
    expect(mockedEmit).toHaveBeenCalledTimes(1);
  });

  it("409 sur conflit de sérialisation, sans diffusion", async () => {
    mockedPrisma.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" })
    );

    const res = await call("c1", { isActive: true });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "concurrentUpdate" });
    expect(mockedEmit).not.toHaveBeenCalled();
  });
});
