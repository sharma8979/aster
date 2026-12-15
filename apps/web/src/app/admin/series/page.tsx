import Link from "next/link";
import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { SeriesDialog } from "@/components/admin/series-forms";
import { StatusBadge } from "@/components/admin/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { formatPrice } from "@/lib/utils";
import { listSeriesAdmin } from "@/server/services/catalogue-admin";

export const metadata = { title: "Test series · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SeriesAdminPage({ searchParams }: PageProps<"/admin/series">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const q = one(sp.q)?.trim() || undefined;
  const status = (["DRAFT", "PUBLISHED", "ARCHIVED"] as const).find((s) => s === one(sp.status));
  const pageNo = Math.max(1, Number(one(sp.page)) || 1);
  const examinationId = one(sp.examinationId) || undefined;
  const [list, exams] = await Promise.all([
    listSeriesAdmin({ page: pageNo, pageSize: 15, q, status, examinationId }),
    prisma.examination.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Test series" description="Bundles of tests sold (or given away) together."
        actions={exams.length === 0
          ? <Button asChild><Link href="/admin/new?goal=series">Create examination &amp; series</Link></Button>
          : <><SeriesDialog examinations={exams} defaultExaminationId={examinationId} /><Button asChild variant="secondary"><Link href="/admin/new?goal=series">Guided setup</Link></Button></>} />
      {exams.length === 0 && <p className="-mt-3 mb-4 text-sm text-muted">A series belongs to an examination, and there are none yet. The guided setup creates both.</p>}
      <form className="mb-4 flex flex-wrap gap-2">
        <Select name="examinationId" defaultValue={examinationId ?? ""} className="w-52"><option value="">All examinations</option>{exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
        <Input name="q" defaultValue={q} placeholder="Search title" className="max-w-xs" />
        <Select name="status" defaultValue={status ?? ""} className="w-40"><option value="">All statuses</option><option>DRAFT</option><option>PUBLISHED</option><option>ARCHIVED</option></Select>
        <Button variant="secondary" type="submit">Filter</Button>
      </form>
      <Table>
        <thead><tr><Th>Title</Th><Th>Exam</Th><Th>Access</Th><Th>Tests</Th><Th>Owners</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {list.items.map((s) => (
            <tr key={s.id}>
              <Td className="font-medium"><Link href={`/admin/series/${s.id}`} className="hover:text-brand">{s.title}</Link></Td>
              <Td>{s.examination.name}</Td>
              <Td>{s.isFree ? <Badge tone="success">Free</Badge> : formatPrice(s.pricePaise)}</Td>
              <Td>{s._count.tests}</Td><Td>{s._count.entitlements}</Td>
              <Td><StatusBadge status={s.status} /></Td>
              <Td><div className="flex items-center justify-end gap-1.5">
                <Button asChild variant="secondary" size="sm"><Link href={`/admin/series/${s.id}`}>Manage</Link></Button>
                {s.status !== "PUBLISHED" ? <ActionButton label="Publish" method="PATCH" url={`/api/admin/series/${s.id}`} body={{ status: "PUBLISHED" }} variant="default" success="Series published" />
                  : <ActionButton label="Unpublish" method="PATCH" url={`/api/admin/series/${s.id}`} body={{ status: "DRAFT" }} confirm="Students will no longer see this series. People who already own it keep access." success="Series unpublished" />}
              </div></Td>
            </tr>
          ))}
          {list.items.length === 0 && <tr><Td colSpan={7} className="py-8 text-center text-muted">No test series match.</Td></tr>}
        </tbody>
      </Table>
      <Pagination page={list.page} totalPages={list.totalPages} total={list.total} basePath="/admin/series" params={{ q, status, examinationId }} />
    </main>
  );
}
