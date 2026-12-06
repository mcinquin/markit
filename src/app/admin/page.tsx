import { requireAdmin } from "@/lib/account-guard";
import { getAdminInvites, getAdminUsers } from "@/lib/data";
import { AdminClient } from "@/components/admin/admin-client";

export default async function AdminPage() {
  const { session } = await requireAdmin();
  const [users, invites] = await Promise.all([getAdminUsers(), getAdminInvites()]);

  return (
    <AdminClient
      currentUserId={session.user.id}
      initialUsers={users}
      initialInvites={invites}
    />
  );
}
