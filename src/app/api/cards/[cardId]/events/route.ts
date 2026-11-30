import { apiError } from "@/lib/api-errors";
import { requireApiAccountReady } from "@/lib/api-auth";
import { getCardIfMember } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { createCardEventStream, SSE_HEADERS } from "@/lib/realtime-stream";

type RouteContext = { params: Promise<{ cardId: string }> };

/**
 * Flux temps réel d'une grille (Server-Sent Events) : cases cochées, bingos et
 * joueurs présents. Même règle d'accès que GET /api/cards/:id (membre ou admin).
 */
export async function GET(req: Request, { params }: RouteContext) {
  const auth = await requireApiAccountReady();
  if (!auth.ok) return auth.response;

  const { cardId } = await params;
  const { user } = auth.session;

  const hasAccess = auth.profile.isAdmin
    ? (await prisma.bingoCard.count({ where: { id: cardId } })) > 0
    : (await getCardIfMember(user.id, cardId)) !== null;
  if (!hasAccess) return apiError("notFound", 404);

  const member = { id: user.id, name: user.name || user.email || "Anonyme" };
  return new Response(createCardEventStream(cardId, member, req.signal), {
    headers: SSE_HEADERS,
  });
}
