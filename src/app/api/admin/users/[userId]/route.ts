import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { apiError } from "@/lib/api-errors";
import { requireApiAdmin } from "@/lib/api-auth";
import { getUserDeletionBlocker } from "@/lib/authz-rules";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ userId: string }> };

/**
 * Supprime un compte (admin du site).
 * Cascade Prisma : comptes OAuth, sessions, appartenances, cases cochées, bingos et invitations créées.
 * Les équipes et grilles créées sont conservées (`createdById` → null).
 * Refusé pour son propre compte et pour l'unique OWNER d'une équipe.
 */
export async function DELETE(_req: Request, { params }: RouteContext) {
  const auth = await requireApiAdmin();
  if (!auth.ok) return auth.response;

  const { userId } = await params;

  try {
    return await deleteUser(auth.session.user.id, userId);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
      return apiError("concurrentUpdate", 409);
    }
    throw err;
  }
}

async function deleteUser(actorId: string, userId: string) {
  // Sérialisable : un changement de rôle concurrent ne laisse pas une équipe sans OWNER
  const result = await prisma.$transaction(
    async (tx) => {
      const target = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!target) return { status: 404, error: "userNotFound" } as const;

      const ownedTeams = await tx.team.findMany({
        where: { members: { some: { userId, role: "OWNER" } } },
        select: { _count: { select: { members: { where: { role: "OWNER" } } } } },
      });
      const soleOwnerTeamCount = ownedTeams.filter((team) => team._count.members <= 1).length;

      const blocker = getUserDeletionBlocker(actorId, { id: target.id, soleOwnerTeamCount });
      if (blocker === "cannotDeleteSelf") {
        return { status: 403, error: blocker } as const;
      }
      if (blocker === "userLastOwner") {
        return { status: 409, error: blocker, count: soleOwnerTeamCount } as const;
      }

      await tx.user.delete({ where: { id: target.id } });
      return { status: 200 } as const;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  if (result.status !== 200) {
    const values = result.error === "userLastOwner" ? { count: result.count } : undefined;
    return apiError(result.error, result.status, { values });
  }
  return NextResponse.json({ ok: true });
}
