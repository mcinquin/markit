import type { DateValue } from "@/types";

/**
 * État d'une partie : `draft` (jamais lancée), `active` (en cours),
 * `ended` (lancée puis terminée : les cases sont verrouillées).
 */
export type GameStatus = "draft" | "active" | "ended";

/** Déduit l'état d'une partie de `isActive` / `playedAt` (utilisable côté client et serveur). */
export function getGameStatus(card: { isActive: boolean; playedAt: DateValue | null }): GameStatus {
  if (card.isActive) return "active";
  return card.playedAt ? "ended" : "draft";
}

/** Réponse de `PATCH /api/cards/:id` : la grille mise à jour et celles terminées par son lancement. */
export type GameStateUpdate = {
  id: string;
  isActive: boolean;
  playedAt: DateValue | null;
  endedCardIds: string[];
};
