import Link from "next/link";
import { Plus } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/admin/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Tests · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const PAGE = 15;

export default async function TestsAdminPage({ searchParams }: PageProps<"/admin/tests">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const q = one(sp.q)?.trim() || undefined;
  const status = (["DRAFT", "PUBLISHED", "ARCHIVED"] as const).find((s) => s === one(sp.status));
  const seriesId = one(sp.seriesId) || undefined;
  const pageNo = Math.max(1, Number(one(sp.page)) || 1);
  const where: Prisma.TestWhereInput = { ...(q && { title: { contains: q, mode: "insensitive" } }), ...(status && { status }), ...(seriesId && { seriesId }) };
  const [items, total, series] = await Promise.all([
    prisma.test.findMany({
      where, orderBy: [{ updatedAt: "desc" }], skip: (pageNo - 1) * PAGE, take: PAGE,
      include: { series: { select: { id: true, title: true, examination: { select: { name: true } } } }, _count: { select: { questions: true, attempts: true } } },
    }),
    prisma.test.count({ where }),
    prisma.testSeries.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Tests" description="Every test across all series. Open one to build it: settings, sections and questions."
        actions={<Button asChild><Link href="/admin/new?goal=test"><Plus />New test</Link></Button>} />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Search title" className="max-w-xs" />
        <Select name="seriesId" defaultValue={seriesId ?? ""} className="w-56"><option value="">All series</option>{series.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</Select>
        <Select name="status" defaultValue={status ?? ""} className="w-40"><option value="">All statuses</option><option>DRAFT</option><option>PUBLISHED</option><option>ARCHIVED</option></Select>
        <Button variant="secondary" type="submit">Filter</Button>
      </form>
      <Table>
        <thead><tr><Th>Test</Th><Th>Series</Th><Th>Questions</Th><Th>Duration</Th><Th>Attempts</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id}>
              <Td className="font-medium"><Link href={`/admin/tests/${t.id}`} className="hover:text-brand">{t.title}</Link></Td>
              <Td><Link href={`/admin/series/${t.series.id}`} className="hover:text-brand">{t.series.title}</Link><p className="text-xs text-muted">{t.series.examination.name}</p></Td>
              <Td>{t._count.questions || <Badge tone="warning">none</Badge>}</Td>
              <Td>{t.durationMinutes} min</Td><Td className="tabular-nums">{t._count.attempts}</Td>
              <Td><StatusBadge status={t.status} /></Td>
              <Td><div className="flex items-center justify-end gap-1.5">
                <Button asChild variant="secondary" size="sm"><Link href={`/admin/tests/${t.id}`}>Open builder</Link></Button>
                <ActionButton label="Delete" method="DELETE" url={`/api/admin/tests/${t.id}`} variant="danger" confirm={`Delete “${t.title}”? If students have attempted it, it is archived instead.`} success="Test deleted" archivedMessage="Test archived" />
              </div></Td>
            </tr>
          ))}
          {items.length === 0 && <tr><Td colSpan={7} className="py-8 text-center text-muted">No tests match. <Link href="/admin/new?goal=test" className="text-brand underline">Create one</Link>.</Td></tr>}
        </tbody>
      </Table>
      <Pagination page={pageNo} totalPages={totalPages} total={total} basePath="/admin/tests" params={{ q, status, seriesId }} />
    </main>
  );
}
