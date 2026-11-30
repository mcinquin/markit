import { formatSseEvent, subscribeToCard, type OnlineMember } from "./realtime";

/** Commentaire SSE périodique : empêche les proxies de couper un flux inactif. */
export const KEEP_ALIVE_MS = 25_000;
/** Délai de reconnexion conseillé au navigateur (`retry:` SSE). */
const RETRY_MS = 3_000;

export const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  // no-transform : pas de compression gzip, qui retiendrait les événements
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
} as const;

/**
 * Flux SSE des événements d'une grille pour une connexion. Le joueur est
 * présent tant que le flux est ouvert ; il disparaît quand le client se
 * déconnecte (`signal` abort) ou annule la lecture.
 */
export function createCardEventStream(
  cardId: string,
  member: OnlineMember,
  signal: AbortSignal
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let cleanup = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup(); // flux déjà fermé
        }
      };

      send(`retry: ${RETRY_MS}\n\n`);
      const unsubscribe = subscribeToCard(cardId, member, (event) => send(formatSseEvent(event)));
      const keepAlive = setInterval(() => send(": keep-alive\n\n"), KEEP_ALIVE_MS);

      let isClosed = false;
      cleanup = () => {
        if (isClosed) return;
        isClosed = true;
        clearInterval(keepAlive);
        signal.removeEventListener("abort", cleanup);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // déjà fermé ou annulé
        }
      };

      if (signal.aborted) cleanup();
      else signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      cleanup();
    },
  });
}
