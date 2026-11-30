/**
 * Accès au flux SSE d'une grille (auth et autorisations mockées).
 */
jest.mock("@/lib/api-auth", () => ({ requireApiAccountReady: jest.fn() }));
jest.mock("@/lib/authz", () => ({ getCardIfMember: jest.fn() }));
jest.mock("@/lib/prisma", () => ({ prisma: { bingoCard: { count: jest.fn() } } }));
jest.mock("@/lib/api-errors", () => ({
  apiError: jest.fn(async (key: string, status: number) =>
    Response.json({ error: key }, { status })
  ),
}));

import { requireApiAccountReady } from "@/lib/api-auth";
import { getCardIfMember } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { getOnlineMembers } from "@/lib/realtime";
import { GET } from "../route";

const mockedAuth = requireApiAccountReady as jest.Mock;
const mockedGetCardIfMember = getCardIfMember as jest.Mock;
const mockedCount = (prisma as unknown as { bingoCard: { count: jest.Mock } }).bingoCard.count;

function session(isAdmin = false) {
  return {
    ok: true,
    session: { user: { id: "u1", name: "Alice", email: "alice@example.com" } },
    profile: { isAdmin },
  };
}

function call(cardId: string, controller = new AbortController()) {
  const req = new Request(`http://localhost/api/cards/${cardId}/events`, {
    signal: controller.signal,
  });
  return GET(req, { params: Promise.resolve({ cardId }) });
}

describe("GET /api/cards/:cardId/events", () => {
  it("renvoie la réponse d'erreur d'auth si non connecté", async () => {
    mockedAuth.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await call("card-1")).status).toBe(401);
  });

  it("404 si l'utilisateur n'est pas membre de l'équipe", async () => {
    mockedAuth.mockResolvedValue(session());
    mockedGetCardIfMember.mockResolvedValue(null);
    expect((await call("card-1")).status).toBe(404);
    expect(getOnlineMembers("card-1")).toEqual([]);
  });

  it("404 pour un admin si la grille n'existe pas", async () => {
    mockedAuth.mockResolvedValue(session(true));
    mockedCount.mockResolvedValue(0);
    expect((await call("missing")).status).toBe(404);
  });

  it("ouvre un flux SSE pour un membre et le marque présent", async () => {
    mockedAuth.mockResolvedValue(session());
    mockedGetCardIfMember.mockResolvedValue({ id: "card-2" });
    const controller = new AbortController();

    const response = await call("card-2", controller);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("no-cache, no-transform");
    expect(getOnlineMembers("card-2")).toEqual([{ id: "u1", name: "Alice" }]);

    controller.abort();
    expect(getOnlineMembers("card-2")).toEqual([]);
  });

  it("ouvre un flux pour un admin non membre", async () => {
    mockedAuth.mockResolvedValue(session(true));
    mockedCount.mockResolvedValue(1);
    const controller = new AbortController();

    expect((await call("card-3", controller)).status).toBe(200);
    expect(mockedGetCardIfMember).not.toHaveBeenCalledWith("u1", "card-3");
    controller.abort();
  });
});
