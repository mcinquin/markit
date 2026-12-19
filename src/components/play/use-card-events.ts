"use client";

import { useEffect, useRef } from "react";
import type {
  BingoAchievedEvent,
  CellUpdatedEvent,
  GameUpdatedEvent,
  OnlineMember,
} from "@/lib/realtime";

const FALLBACK_POLL_MS = 3000;

export type CardEventHandlers = {
  onCellUpdated: (event: CellUpdatedEvent) => void;
  onBingoAchieved: (event: BingoAchievedEvent) => void;
  onMembersUpdated: (members: OnlineMember[]) => void;
  onGameUpdated: (event: GameUpdatedEvent) => void;
  /** Recharge la grille : après une reconnexion, ou en polling si le flux est coupé. */
  onResync: () => void;
};

function parseEventData<T>(event: Event): T | null {
  try {
    return JSON.parse((event as MessageEvent<string>).data) as T;
  } catch {
    return null;
  }
}

/**
 * Abonnement temps réel à une grille (cases, bingos, présence, état de la partie) via Server-Sent Events, avec reconnexion
 * automatique (EventSource) et polling de secours tant que le flux est coupé.
 */
export function useCardEvents(cardId: string, handlers: CardEventHandlers) {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    let source: EventSource | null = null;
    let isConnected = false;
    let hasConnected = false;

    const listen = <T,>(type: string, handle: (data: T) => void) => {
      source?.addEventListener(type, (event) => {
        const data = parseEventData<T>(event);
        if (data !== null) handle(data);
      });
    };

    const open = () => {
      source?.close();
      source = new EventSource(`/api/cards/${cardId}/events`);
      listen<CellUpdatedEvent>("cell-updated", (data) => handlersRef.current.onCellUpdated(data));
      listen<BingoAchievedEvent>("bingo-achieved", (data) =>
        handlersRef.current.onBingoAchieved(data)
      );
      listen<OnlineMember[]>("members-updated", (data) =>
        handlersRef.current.onMembersUpdated(data)
      );
      listen<GameUpdatedEvent>("game-updated", (data) => handlersRef.current.onGameUpdated(data));
      source.onopen = () => {
        isConnected = true;
        // Événements manqués pendant la coupure : on resynchronise la grille.
        if (hasConnected) handlersRef.current.onResync();
        hasConnected = true;
      };
      source.onerror = () => {
        isConnected = false;
      };
    };

    open();

    const pollTimer = setInterval(() => {
      if (document.visibilityState === "hidden" || isConnected) return;
      handlersRef.current.onResync();
    }, FALLBACK_POLL_MS);

    const onVisible = () => {
      if (document.visibilityState !== "visible" || isConnected) return;
      // Flux fermé définitivement (ex. réponse non 200) : on retente.
      if (source?.readyState === EventSource.CLOSED) open();
      handlersRef.current.onResync();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", onVisible);
      source?.close();
      source = null;
    };
  }, [cardId]);
}
