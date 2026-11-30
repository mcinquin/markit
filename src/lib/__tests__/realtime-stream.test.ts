import { emitCellUpdated, getOnlineMembers } from "@/lib/realtime";
import { createCardEventStream, KEEP_ALIVE_MS } from "@/lib/realtime-stream";

const alice = { id: "u1", name: "Alice" };
const decoder = new TextDecoder();

async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const { value } = await reader.read();
  return decoder.decode(value);
}

describe("createCardEventStream", () => {
  afterEach(() => jest.useRealTimers());

  it("envoie retry, la présence puis les événements de la grille", async () => {
    const controller = new AbortController();
    const reader = createCardEventStream("stream-a", alice, controller.signal).getReader();

    expect(await readChunk(reader)).toBe("retry: 3000\n\n");
    expect(await readChunk(reader)).toBe(
      'event: members-updated\ndata: [{"id":"u1","name":"Alice"}]\n\n'
    );

    emitCellUpdated("stream-a", { cellId: "c1", checked: true, userName: "Bob" });
    expect(await readChunk(reader)).toBe(
      'event: cell-updated\ndata: {"cellId":"c1","checked":true,"userName":"Bob"}\n\n'
    );
    controller.abort();
  });

  it("retire le joueur et ferme le flux quand le client se déconnecte", async () => {
    const controller = new AbortController();
    const reader = createCardEventStream("stream-b", alice, controller.signal).getReader();
    expect(getOnlineMembers("stream-b")).toEqual([alice]);

    controller.abort();
    expect(getOnlineMembers("stream-b")).toEqual([]);

    await readChunk(reader); // retry
    await readChunk(reader); // members-updated
    expect((await reader.read()).done).toBe(true);
  });

  it("retire le joueur quand la lecture est annulée", async () => {
    const reader = createCardEventStream("stream-c", alice, new AbortController().signal).getReader();
    await reader.cancel();
    expect(getOnlineMembers("stream-c")).toEqual([]);
  });

  it("ne s'abonne pas durablement si la requête est déjà annulée", () => {
    const controller = new AbortController();
    controller.abort();
    createCardEventStream("stream-d", alice, controller.signal);
    expect(getOnlineMembers("stream-d")).toEqual([]);
  });

  it("envoie un keep-alive périodique", async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const reader = createCardEventStream("stream-e", alice, controller.signal).getReader();
    await readChunk(reader);
    await readChunk(reader);

    jest.advanceTimersByTime(KEEP_ALIVE_MS);
    expect(await readChunk(reader)).toBe(": keep-alive\n\n");
    controller.abort();
  });
});
