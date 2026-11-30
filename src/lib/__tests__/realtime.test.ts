import {
  emitBingoAchieved,
  emitCellUpdated,
  formatSseEvent,
  getOnlineMembers,
  subscribeToCard,
  type RealtimeEvent,
} from "@/lib/realtime";

const alice = { id: "u1", name: "Alice" };
const bob = { id: "u2", name: "Bob" };

function collect() {
  const events: RealtimeEvent[] = [];
  return { events, listener: (event: RealtimeEvent) => events.push(event) };
}

describe("subscribeToCard", () => {
  it("ajoute le joueur et lui envoie la liste des présents", () => {
    const { events, listener } = collect();
    const unsubscribe = subscribeToCard("card-a", alice, listener);

    expect(getOnlineMembers("card-a")).toEqual([alice]);
    expect(events).toEqual([{ type: "members-updated", data: [alice] }]);
    unsubscribe();
  });

  it("diffuse les départs et vide la présence", () => {
    const first = collect();
    const unsubscribeAlice = subscribeToCard("card-b", alice, first.listener);
    const unsubscribeBob = subscribeToCard("card-b", bob, collect().listener);

    unsubscribeBob();
    expect(first.events.at(-1)).toEqual({ type: "members-updated", data: [alice] });

    unsubscribeAlice();
    expect(getOnlineMembers("card-b")).toEqual([]);
  });

  it("compte un utilisateur une seule fois même avec plusieurs onglets", () => {
    const unsubscribe1 = subscribeToCard("card-c", alice, collect().listener);
    const unsubscribe2 = subscribeToCard("card-c", alice, collect().listener);

    expect(getOnlineMembers("card-c")).toEqual([alice]);
    unsubscribe1();
    expect(getOnlineMembers("card-c")).toEqual([alice]);
    unsubscribe2();
    expect(getOnlineMembers("card-c")).toEqual([]);
  });

  it("désabonnement idempotent", () => {
    const other = collect();
    const unsubscribeOther = subscribeToCard("card-d", bob, other.listener);
    const unsubscribe = subscribeToCard("card-d", alice, collect().listener);
    const before = other.events.length;

    unsubscribe();
    unsubscribe();
    expect(other.events.length).toBe(before + 1);
    unsubscribeOther();
  });
});

describe("émissions", () => {
  it("n'atteignent que les abonnés de la grille", () => {
    const onCard = collect();
    const onOther = collect();
    const unsubscribe1 = subscribeToCard("card-e", alice, onCard.listener);
    const unsubscribe2 = subscribeToCard("card-f", bob, onOther.listener);

    emitCellUpdated("card-e", { cellId: "c1", checked: true, userName: "Alice" });
    emitBingoAchieved("card-e", { userName: "Alice", type: "row", index: 0 });

    expect(onCard.events.slice(-2)).toEqual([
      { type: "cell-updated", data: { cellId: "c1", checked: true, userName: "Alice" } },
      { type: "bingo-achieved", data: { userName: "Alice", type: "row", index: 0 } },
    ]);
    expect(onOther.events.map((e) => e.type)).toEqual(["members-updated"]);
    unsubscribe1();
    unsubscribe2();
  });

  it("sans abonné : no-op", () => {
    expect(() =>
      emitCellUpdated("card-none", { cellId: "c1", checked: false, userName: "?" })
    ).not.toThrow();
  });
});

describe("formatSseEvent", () => {
  it("produit un bloc SSE nommé avec données JSON", () => {
    expect(formatSseEvent({ type: "members-updated", data: [alice] })).toBe(
      'event: members-updated\ndata: [{"id":"u1","name":"Alice"}]\n\n'
    );
  });
});
