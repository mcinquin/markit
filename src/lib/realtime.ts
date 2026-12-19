import { EventEmitter } from "node:events";

export type CellUpdatedEvent = {
  cellId: string;
  checked: boolean;
  userName: string;
};

export type BingoAchievedEvent = {
  userName: string;
  type: "row" | "column" | "diagonal";
  index: number;
};

export type OnlineMember = { id: string; name: string };

/** Partie lancée (`isActive: true`) ou terminée ; `playedAt` en ISO 8601. */
export type GameUpdatedEvent = {
  isActive: boolean;
  playedAt: string | null;
  userName: string;
};

/** Événements diffusés aux joueurs d'une grille (nom = champ `event:` SSE). */
export type RealtimeEvent =
  | { type: "cell-updated"; data: CellUpdatedEvent }
  | { type: "bingo-achieved"; data: BingoAchievedEvent }
  | { type: "members-updated"; data: OnlineMember[] }
  | { type: "game-updated"; data: GameUpdatedEvent };

type RealtimeListener = (event: RealtimeEvent) => void;

type RealtimeHub = {
  emitter: EventEmitter;
  /** cardId → connexionId → joueur connecté. */
  presence: Map<string, Map<string, OnlineMember>>;
};

const globalForRealtime = globalThis as typeof globalThis & { markitRealtime?: RealtimeHub };

/**
 * Bus en mémoire partagé par tous les route handlers du process (singleton sur
 * globalThis : les bundles de routes peuvent instancier ce module plusieurs fois).
 * Une seule instance de l'app : pas de diffusion inter-process.
 */
function getHub(): RealtimeHub {
  if (!globalForRealtime.markitRealtime) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0); // un listener par onglet ouvert
    globalForRealtime.markitRealtime = { emitter, presence: new Map() };
  }
  return globalForRealtime.markitRealtime;
}

function publish(cardId: string, event: RealtimeEvent) {
  getHub().emitter.emit(cardId, event);
}

/** Joueurs connectés à une grille, un par utilisateur (plusieurs onglets possibles). */
export function getOnlineMembers(cardId: string): OnlineMember[] {
  const connections = getHub().presence.get(cardId);
  if (!connections) return [];
  const byUser = new Map<string, OnlineMember>();
  for (const member of connections.values()) byUser.set(member.id, member);
  return Array.from(byUser.values());
}

function broadcastMembers(cardId: string) {
  publish(cardId, { type: "members-updated", data: getOnlineMembers(cardId) });
}

/**
 * Abonne une connexion aux événements d'une grille et l'ajoute à la présence.
 * Le nouvel abonné reçoit aussi la liste des joueurs à jour.
 * @returns Fonction de désabonnement (idempotente), qui met à jour la présence.
 */
export function subscribeToCard(
  cardId: string,
  member: OnlineMember,
  listener: RealtimeListener
): () => void {
  const { emitter, presence } = getHub();
  const connectionId = crypto.randomUUID();

  emitter.on(cardId, listener);
  if (!presence.has(cardId)) presence.set(cardId, new Map());
  presence.get(cardId)!.set(connectionId, member);
  broadcastMembers(cardId);

  let isSubscribed = true;
  return () => {
    if (!isSubscribed) return;
    isSubscribed = false;
    emitter.off(cardId, listener);
    const connections = presence.get(cardId);
    connections?.delete(connectionId);
    if (connections?.size === 0) presence.delete(cardId);
    broadcastMembers(cardId);
  };
}

/** Diffuse une mise à jour de case à tous les joueurs de la grille. */
export function emitCellUpdated(cardId: string, event: CellUpdatedEvent) {
  publish(cardId, { type: "cell-updated", data: event });
}

/**
 * Diffuse un bingo validé côté serveur à tous les joueurs de la grille
 * (y compris celui qui a coché la case gagnante).
 */
export function emitBingoAchieved(cardId: string, event: BingoAchievedEvent) {
  publish(cardId, { type: "bingo-achieved", data: event });
}

/** Diffuse le lancement ou la fin d'une partie à tous les joueurs de la grille. */
export function emitGameUpdated(cardId: string, event: GameUpdatedEvent) {
  publish(cardId, { type: "game-updated", data: event });
}

/** Sérialise un événement au format Server-Sent Events. */
export function formatSseEvent(event: RealtimeEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
}
