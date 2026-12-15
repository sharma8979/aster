import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { SeriesDialog, TestDialog } from "@/components/admin/series-forms";
import { StatusBadge } from "@/components/admin/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { formatPrice } from "@/lib/utils";
import { getSeriesAdmin } from "@/server/services/catalogue-admin";

export default async function SeriesDetailPage({ params }: PageProps<"/admin/series/[id]">) {
  await requireRole("ADMIN");
  const { id } = await params;
  const s = await getSeriesAdmin(id).catch(() => null);
  if (!s) notFound();
  const exams = await prisma.examination.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <Link href="/admin/series" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" />All series</Link>
      <PageHeader
        title={s.title}
        description={`${s.examination.name} · ${s.isFree ? "Free" : formatPrice(s.pricePaise)} · ${s.difficulty.toLowerCase()}`}
        actions={<>
          <StatusBadge status={s.status} />
          <SeriesDialog examinations={exams} series={{ id: s.id, examinationId: s.examinationId, title: s.title, description: s.description, difficulty: s.difficulty, isFree: s.isFree, pricePaise: s.pricePaise, validityDays: s.validityDays }} />
          {s.status !== "PUBLISHED" ? <ActionButton label="Publish series" method="PATCH" url={`/api/admin/series/${s.id}`} body={{ status: "PUBLISHED" }} variant="default" size="md" success="Series published" />
            : <ActionButton label="Unpublish" method="PATCH" url={`/api/admin/series/${s.id}`} body={{ status: "DRAFT" }} size="md" confirm="Hide this series from students? Existing owners keep access." success="Series unpublished" />}
        </>}
      />
      {s.description && <p className="-mt-3 mb-6 max-w-2xl text-sm text-muted">{s.description}</p>}

      <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Tests ({s.tests.length})</h2><TestDialog seriesId={s.id} /></div>
      <Table>
        <thead><tr><Th>#</Th><Th>Title</Th><Th>Questions</Th><Th>Marks</Th><Th>Duration</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {s.tests.map((t, i) => (
            <tr key={t.id}>
              <Td>{i + 1}</Td>
              <Td className="font-medium"><Link href={`/admin/tests/${t.id}`} className="hover:text-brand">{t.title}</Link></Td>
              <Td>{t._count.questions || <Badge tone="warning">none</Badge>}</Td>
              <Td>{Number(t.totalMarks)}</Td><Td>{t.durationMinutes} min</Td>
              <Td><StatusBadge status={t.status} /></Td>
              <Td><div className="flex items-center justify-end gap-1.5">
                <Button asChild variant="secondary" size="sm"><Link href={`/admin/tests/${t.id}`}>Open builder</Link></Button>
                <ActionButton label="Delete" method="DELETE" url={`/api/admin/tests/${t.id}`} variant="danger" confirm={`Delete “${t.title}”? If students have attempted it, it is archived instead.`} success="Test deleted" archivedMessage="Test archived" />
              </div></Td>
            </tr>
          ))}
          {s.tests.length === 0 && <tr><Td colSpan={7} className="py-8 text-center text-muted">No tests yet. Create the first one.</Td></tr>}
        </tbody>
      </Table>
    </main>
  );
}
