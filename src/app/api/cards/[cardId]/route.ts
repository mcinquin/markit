import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { apiError } from "@/lib/api-errors";
import { requireApiAccountReady } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { getCardIfMember, getTeamActor } from "@/lib/authz";
import { canDeleteCard } from "@/lib/authz-rules";
import { getPlayCard } from "@/lib/data";
import type { GameStateUpdate } from "@/lib/game-status";
import { emitGameUpdated } from "@/lib/realtime";
import { updateCardSchema } from "@/lib/schemas/card";
import { parseJsonBody } from "@/lib/schemas/parse";

type RouteContext = { params: Promise<{ cardId: string }> };

export async function GET(_req: Request, { params }: RouteContext) {
  const auth = await requireApiAccountReady();
  if (!auth.ok) return auth.response;

  const { cardId } = await params;

  if (!auth.profile.isAdmin && !(await getCardIfMember(auth.session.user.id, cardId))) {
    return apiError("notFound", 404);
  }

  const card = await getPlayCard(cardId);
  if (!card) return apiError("notFound", 404);

  return NextResponse.json(card);
}

/**
 * Lance (`isActive: true`) ou termine une partie (membre de l'équipe ou admin du site).
 * Une seule partie en cours par équipe : lancer une grille termine la précédente.
 * Le changement est diffusé aux joueurs de chaque grille concernée.
 */
export async function PATCH(req: Request, { params }: RouteContext) {
  const auth = await requireApiAccountReady();
  if (!auth.ok) return auth.response;

  const { cardId } = await params;
  const { user } = auth.session;

  const card = await prisma.bingoCard.findUnique({
    where: { id: cardId },
    select: { teamId: true },
  });
  if (!card) return apiError("notFound", 404);

  const actor = await getTeamActor(user.id, card.teamId, auth.profile.isAdmin);
  if (!actor) return apiError("notFound", 404);

  const parsed = await parseJsonBody(req, updateCardSchema);
  if (!parsed.ok) return parsed.response;

  let result: Awaited<ReturnType<typeof setGameActive>>;
  try {
    result = await setGameActive(cardId, card.teamId, parsed.data.isActive);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2034") return apiError("concurrentUpdate", 409);
      if (err.code === "P2025") return apiError("notFound", 404); // supprimée entre-temps
    }
    throw err;
  }

  const userName = user.name || user.email || "?";
  for (const c of [result.card, ...result.ended]) {
    emitGameUpdated(c.id, {
      isActive: c.isActive,
      playedAt: c.playedAt?.toISOString() ?? null,
      userName,
    });
  }

  const body: GameStateUpdate = {
    ...result.card,
    endedCardIds: result.ended.map((c) => c.id),
  };
  return NextResponse.json(body);
}

export async function DELETE(_req: Request, { params }: RouteContext) {
  const auth = await requireApiAccountReady();
  if (!auth.ok) return auth.response;

  const { cardId } = await params;

  const card = await prisma.bingoCard.findUnique({
    where: { id: cardId },
    select: { teamId: true, createdById: true },
  });
  if (!card) return apiError("notFound", 404);

  const actor = await getTeamActor(auth.session.user.id, card.teamId, auth.profile.isAdmin);
  if (!actor) return apiError("notFound", 404);

  if (!canDeleteCard(actor, card.createdById)) {
    return apiError("deleteForbidden", 403);
  }

  await prisma.bingoCard.delete({ where: { id: cardId } });
  return NextResponse.json({ ok: true });
}

type GameCardState = { id: string; isActive: boolean; playedAt: Date | null };

async function setGameActive(
  cardId: string,
  teamId: string,
  isActive: boolean
): Promise<{ card: GameCardState; ended: GameCardState[] }> {
  // Sérialisable : deux lancements simultanés ne laissent pas deux parties en cours
  return prisma.$transaction(
    async (tx) => {
      const previous = isActive
        ? await tx.bingoCard.findMany({
            where: { teamId, isActive: true, id: { not: cardId } },
            select: { id: true, playedAt: true },
          })
        : [];
      if (previous.length > 0) {
        await tx.bingoCard.updateMany({
          where: { id: { in: previous.map((c) => c.id) } },
          data: { isActive: false },
        });
      }

      const card = await tx.bingoCard.update({
        where: { id: cardId },
        data: { isActive, playedAt: isActive ? new Date() : undefined },
        select: { id: true, isActive: true, playedAt: true },
      });
      return { card, ended: previous.map((c) => ({ ...c, isActive: false })) };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}
