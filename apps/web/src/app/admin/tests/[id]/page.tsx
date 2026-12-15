import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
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
  const series = await prisma.testSeries.findUnique({ where: { id: t.seriesId }, select: { title: true } });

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
      <TestBuilder key={`${t.id}-${t.status}`} test={test} />
    </main>
  );
}
