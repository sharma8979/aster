import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/admin/status-badge";
import { RoleSelect, StaffDialog } from "@/components/admin/user-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { isSuperAdmin } from "@/lib/auth/rbac";
import { userListQuery } from "@/lib/validation/user";
import { listUsers } from "@/server/services/users";

export const metadata = { title: "Users · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const fmt = (d: Date) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(d);

export default async function UsersAdminPage({ searchParams }: PageProps<"/admin/users">) {
  const me = await requireRole("ADMIN");
  const sp = await searchParams;
  const parsed = userListQuery.safeParse({ page: one(sp.page), q: one(sp.q), role: one(sp.role), status: one(sp.status), pageSize: 20 });
  const f = parsed.success ? parsed.data : userListQuery.parse({});
  const list = await listUsers(f);
  const superAdmin = isSuperAdmin(me.role);

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Users" description={superAdmin ? "Manage students and staff." : "Suspend or reactivate students. Only super admins can change roles."} actions={superAdmin ? <StaffDialog /> : undefined} />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={f.q} placeholder="Search name or email" className="max-w-xs" />
        <Select name="role" defaultValue={f.role ?? ""} className="w-40"><option value="">All roles</option><option>STUDENT</option><option>ADMIN</option><option>SUPER_ADMIN</option></Select>
        <Select name="status" defaultValue={f.status ?? ""} className="w-40"><option value="">All statuses</option><option>ACTIVE</option><option>SUSPENDED</option></Select>
        <Button variant="secondary" type="submit">Filter</Button>
      </form>
      <Table>
        <thead><tr><Th>User</Th><Th>Role</Th><Th>Status</Th><Th>Joined</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {list.items.map((u) => {
            const isMe = u.id === me.id;
            const canAct = !isMe && (superAdmin || u.role === "STUDENT");
            return (
              <tr key={u.id}>
                <Td><p className="font-medium">{u.name ?? "—"} {isMe && <Badge tone="brand">you</Badge>} {u.twoFactorEnabled && <Badge tone="success">2FA</Badge>}</p><p className="text-xs text-muted">{u.email}</p></Td>
                <Td>{superAdmin && !isMe ? <RoleSelect userId={u.id} role={u.role} /> : <Badge tone={u.role === "STUDENT" ? "neutral" : "brand"}>{u.role}</Badge>}</Td>
                <Td><StatusBadge status={u.status} /></Td>
                <Td className="text-muted">{fmt(u.createdAt)}</Td>
                <Td><div className="flex justify-end gap-2">
                  {superAdmin && !isMe && u.twoFactorEnabled && <ActionButton label="Reset 2FA" method="POST" url={`/api/admin/users/${u.id}/2fa-reset`} confirm={`Switch off two-factor for ${u.email}? They will be signed out and can set it up again after signing in with their password.`} success="Two-factor reset" />}
                  {canAct && (u.status === "ACTIVE"
                    ? <ActionButton label="Suspend" method="PATCH" url={`/api/admin/users/${u.id}`} body={{ status: "SUSPENDED" }} variant="danger" confirm={`Suspend ${u.email}? They will no longer be able to sign in.`} success="User suspended" />
                    : <ActionButton label="Reactivate" method="PATCH" url={`/api/admin/users/${u.id}`} body={{ status: "ACTIVE" }} success="User reactivated" />)}
                </div></Td>
              </tr>
            );
          })}
          {list.items.length === 0 && <tr><Td colSpan={5} className="py-8 text-center text-muted">No users match.</Td></tr>}
        </tbody>
      </Table>
      <Pagination page={list.page} totalPages={list.totalPages} total={list.total} basePath="/admin/users" params={{ q: f.q, role: f.role, status: f.status }} />
    </main>
  );
}
