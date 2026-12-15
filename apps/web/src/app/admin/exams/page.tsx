import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin/page-header";
import { CategoryDialog, ExaminationDialog } from "@/components/admin/exam-forms";
import { ActionButton } from "@/components/admin/action-button";
import { Pagination } from "@/components/admin/pagination";
import { StatusBadge } from "@/components/admin/status-badge";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { listCategories, listExaminations } from "@/server/services/catalogue-admin";

export const metadata = { title: "Examinations · Admin" };

export default async function ExamsAdminPage({ searchParams }: PageProps<"/admin/exams">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const pageNo = Math.max(1, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1);
  const [cats, exams, allCats] = await Promise.all([
    listCategories({ page: 1, pageSize: 100 }),
    listExaminations({ page: pageNo, pageSize: 15 }),
    prisma.examCategory.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Examinations" description="Categories group examinations; each examination holds test series. Students see a series only when its category, examination and the series are all published."
        actions={<Button asChild variant="secondary"><Link href="/admin/new?goal=exam">Guided setup</Link></Button>} />
      {allCats.length === 0 && <p className="-mt-3 mb-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">Start by creating a category below — an examination needs one. Or use the guided setup, which creates both.</p>}

      <section>
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Categories</h2><CategoryDialog /></div>
        <Table>
          <thead><tr><Th>Name</Th><Th>Examinations</Th><Th>Order</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>
            {cats.items.map((c) => (
              <tr key={c.id}>
                <Td className="font-medium">{c.name}</Td><Td>{c._count.examinations}</Td><Td>{c.sortOrder}</Td><Td><StatusBadge status={c.status} /></Td>
                <Td><div className="flex items-center justify-end gap-1">
                  {c.status !== "ARCHIVED" && (c.status === "PUBLISHED"
                    ? <ActionButton label="Unpublish" method="PATCH" url={`/api/admin/categories/${c.id}`} body={{ status: "DRAFT" }} confirm="Hide this category and everything in it from students? People who already own a series keep access." success="Category unpublished" />
                    : <ActionButton label="Publish" method="PATCH" url={`/api/admin/categories/${c.id}`} body={{ status: "PUBLISHED" }} variant="default" success="Category published" />)}
                  <CategoryDialog category={{ id: c.id, name: c.name, description: c.description, sortOrder: c.sortOrder, status: c.status }} />
                  <ActionButton label={c._count.examinations ? "Archive" : "Delete"} method="DELETE" url={`/api/admin/categories/${c.id}`} variant="danger"
                    confirm={c._count.examinations ? `“${c.name}” has examinations, so it will be archived (hidden, not deleted).` : `Delete “${c.name}” permanently?`}
                    success="Category deleted" archivedMessage="Category archived" />
                </div></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section className="mt-10">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Examinations</h2><ExaminationDialog categories={allCats} /></div>
        <Table>
          <thead><tr><Th>Name</Th><Th>Category</Th><Th>Series</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>
            {exams.items.map((e) => (
              <tr key={e.id}>
                <Td className="font-medium">{e.name}</Td><Td>{e.category.name}</Td><Td>{e._count.testSeries}</Td><Td><StatusBadge status={e.status} /></Td>
                <Td><div className="flex items-center justify-end gap-1">
                  {e.status !== "ARCHIVED" && (e.status === "PUBLISHED"
                    ? <ActionButton label="Unpublish" method="PATCH" url={`/api/admin/examinations/${e.id}`} body={{ status: "DRAFT" }} confirm="Hide this examination and its series from students? People who already own a series keep access." success="Examination unpublished" />
                    : <ActionButton label="Publish" method="PATCH" url={`/api/admin/examinations/${e.id}`} body={{ status: "PUBLISHED" }} variant="default" success="Examination published" />)}
                  <Button asChild variant="ghost" size="sm"><Link href={`/admin/series?examinationId=${e.id}`}>Series</Link></Button>
                  <ExaminationDialog categories={allCats} examination={{ id: e.id, categoryId: e.categoryId, name: e.name, description: e.description, status: e.status }} />
                  <ActionButton label={e._count.testSeries ? "Archive" : "Delete"} method="DELETE" url={`/api/admin/examinations/${e.id}`} variant="danger"
                    confirm={e._count.testSeries ? `“${e.name}” has test series, so it will be archived.` : `Delete “${e.name}” permanently?`}
                    success="Examination deleted" archivedMessage="Examination archived" />
                </div></Td>
              </tr>
            ))}
            {exams.items.length === 0 && <tr><Td colSpan={5} className="py-8 text-center text-muted">No examinations yet.</Td></tr>}
          </tbody>
        </Table>
        <Pagination page={exams.page} totalPages={exams.totalPages} total={exams.total} basePath="/admin/exams" params={{}} />
      </section>
    </main>
  );
}
