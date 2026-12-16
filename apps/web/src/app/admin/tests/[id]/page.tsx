import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { TestBuilder, type BuilderTest } from "@/components/admin/test-builder";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { getTestAdmin } from "@/server/services/tests";

export const metadata = { title: "Test builder · Admin" };

export default async function TestBuilderPage({ params }: PageProps<"/admin/tests/[id]">) {
  await requireRole("ADMIN");
  const { id } = await params;
  const t = await getTestAdmin(id).catch(() => null);
  if (!t) notFound();
  const series = await prisma.testSeries.findUnique({
    where: { id: t.seriesId },
    select: { title: true, status: true, examination: { select: { id: true, name: true, status: true, category: { select: { name: true, status: true } } } } },
  });
  // Students only see a test when the test, its series, its exam and its category are all published.
  const hiddenBy = !series ? null
    : series.status !== "PUBLISHED" ? "series"
    : series.examination.status !== "PUBLISHED" ? "exam"
    : series.examination.category.status !== "PUBLISHED" ? "category" : null;

  const test: BuilderTest = {
    id: t.id, seriesId: t.seriesId, title: t.title, status: t.status, instructions: t.instructions,
    durationMinutes: t.durationMinutes, defaultMarks: Number(t.defaultMarks), defaultNegative: Number(t.defaultNegative),
    shuffleQuestions: t.shuffleQuestions, shuffleOptions: t.shuffleOptions, isFreePreview: t.isFreePreview, attempts: t._count.attempts,
    sections: t.sections.map((s) => ({ name: s.name, durationMinutes: s.durationMinutes })),
    items: t.questions.map((tq) => ({
      questionId: tq.questionId, sectionIndex: Math.max(0, t.sections.findIndex((s) => s.id === tq.sectionId)),
      marks: Number(tq.marks), negativeMarks: Number(tq.negativeMarks),
      statement: tq.question.statement, subject: tq.question.subject, topic: tq.question.topic,
      options: tq.question.options.map((o) => ({ label: o.label, text: o.text, isCorrect: o.isCorrect })),
    })),
  };

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <Link href={`/admin/series/${t.seriesId}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" />{series?.title ?? "Series"}</Link>
      <PageHeader title={t.title} description="Build the test: settings, sections and questions." actions={<StatusBadge status={t.status} />} />
      {series && hiddenBy && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <p>
            <span className="font-medium">Students can&apos;t see this test yet.</span>{" "}
            {hiddenBy === "series" && (t.status === "PUBLISHED"
              ? <>Its series “{series.title}” is still a draft. Publish the series to make its published tests visible.</>
              : <>Publish this test, then publish its series “{series.title}”.</>)}
            {hiddenBy === "exam" && <>Its exam “{series.examination.name}” is not published.</>}
            {hiddenBy === "category" && <>Its category “{series.examination.category.name}” is not published.</>}
          </p>
          {hiddenBy === "series" && t.status === "PUBLISHED" && (
            <ActionButton label="Publish series" method="PATCH" url={`/api/admin/series/${t.seriesId}`} body={{ status: "PUBLISHED" }} variant="default" success="Series published — its published tests are now visible to students" />
          )}
          {hiddenBy !== "series" && <Link href={`/admin/series/${t.seriesId}`} className="font-medium underline">Fix it on the series page</Link>}
        </div>
      )}
      <TestBuilder key={`${t.id}-${t.status}`} test={test} />
    </main>
  );
}
