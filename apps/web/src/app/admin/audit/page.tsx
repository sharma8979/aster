import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { listAuditLogs } from "@/server/services/audit-query";

export const metadata = { title: "Audit log · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const fmt = (d: Date) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "medium" }).format(d);

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const entityType = one(sp.entityType); const q = one(sp.q);
  const list = await listAuditLogs({ page: Math.max(1, Number(one(sp.page)) || 1), pageSize: 25, entityType, q });
  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Audit log" description="Every administrative change, who made it and when." />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Search action or admin email" className="max-w-xs" />
        <Select name="entityType" defaultValue={entityType ?? ""} className="w-44"><option value="">All entities</option>{list.entityTypes.map((t) => <option key={t}>{t}</option>)}</Select>
        <Button variant="secondary" type="submit">Filter</Button>
      </form>
      <Table>
        <thead><tr><Th>When</Th><Th>Admin</Th><Th>Action</Th><Th>Entity</Th><Th>Details</Th></tr></thead>
        <tbody>
          {list.items.map((l) => (
            <tr key={l.id}>
              <Td className="whitespace-nowrap text-muted">{fmt(l.createdAt)}</Td>
              <Td>{l.actor?.email ?? <span className="text-muted">deleted user</span>}</Td>
              <Td><Badge tone="brand">{l.action}</Badge></Td>
              <Td className="text-xs">{l.entityType}<span className="block font-mono text-muted">{l.entityId?.slice(0, 12)}</span></Td>
              <Td className="max-w-xs truncate font-mono text-xs text-muted" title={l.metadata ? JSON.stringify(l.metadata) : ""}>{l.metadata ? JSON.stringify(l.metadata) : "—"}</Td>
            </tr>
          ))}
          {list.items.length === 0 && <tr><Td colSpan={5} className="py-8 text-center text-muted">No activity recorded.</Td></tr>}
        </tbody>
      </Table>
      <Pagination page={list.page} totalPages={list.totalPages} total={list.total} basePath="/admin/audit" params={{ q, entityType }} />
    </main>
  );
}
