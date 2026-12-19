/**
 * Cocher une case : verrouillage des parties terminées (auth et Prisma mockés).
 */
jest.mock("@/lib/api-auth", () => ({ requireApiAccountReady: jest.fn() }));
jest.mock("@/lib/authz", () => ({ getCardIfMember: jest.fn() }));
jest.mock("@/lib/bingo-achievements", () => ({ persistNewBingos: jest.fn() }));
jest.mock("@/lib/realtime", () => ({ emitCellUpdated: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    cell: { findFirst: jest.fn() },
    checkedCell: { upsert: jest.fn(), deleteMany: jest.fn() },
  },
}));
jest.mock("@/lib/api-errors", () => ({
  apiError: jest.fn(async (key: string, status: number) =>
    Response.json({ error: key }, { status })
  ),
}));

import { requireApiAccountReady } from "@/lib/api-auth";
import { getCardIfMember } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { POST } from "../route";

const mockedAuth = requireApiAccountReady as jest.Mock;
const mockedGetCard = getCardIfMember as jest.Mock;
const mockedPrisma = prisma as unknown as {
  cell: { findFirst: jest.Mock };
  checkedCell: { upsert: jest.Mock; deleteMany: jest.Mock };
};

function card(isActive: boolean, playedAt: Date | null) {
  return { id: "c1", teamId: "t1", rows: 3, cols: 3, freeCenter: true, isActive, playedAt, role: "MEMBER" };
}

function call(checked: boolean) {
  const req = new Request("http://localhost/api/cards/c1/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cellId: "cell-1", checked }),
  });
  return POST(req, { params: Promise.resolve({ cardId: "c1" }) });
}

describe("POST /api/cards/:cardId/check", () => {
  beforeEach(() => {
    mockedAuth.mockResolvedValue({
      ok: true,
      session: { user: { id: "u1", name: "Alice", email: "alice@example.com" } },
      profile: { isAdmin: false },
    });
    mockedPrisma.cell.findFirst.mockResolvedValue({ id: "cell-1" });
    mockedPrisma.checkedCell.upsert.mockResolvedValue({ id: "k1", cellId: "cell-1" });
  });

  it("409 si la partie est terminée, sans écriture", async () => {
    mockedGetCard.mockResolvedValue(card(false, new Date()));

    for (const checked of [true, false]) {
      const res = await call(checked);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "gameEnded" });
    }
    expect(mockedPrisma.checkedCell.upsert).not.toHaveBeenCalled();
    expect(mockedPrisma.checkedCell.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["en cours", card(true, new Date())],
    ["jamais lancée", card(false, null)],
  ])("coche une case d'une partie %s", async (_label, access) => {
    mockedGetCard.mockResolvedValue(access);

    expect((await call(true)).status).toBe(200);
    expect(mockedPrisma.checkedCell.upsert).toHaveBeenCalled();
  });
});
