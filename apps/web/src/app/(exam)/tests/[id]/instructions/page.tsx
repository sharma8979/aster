import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, Clock, FileText, ListChecks, MinusCircle, Target } from "lucide-react";
import { StartTestButton } from "@/components/marketing/start-test-button";
import { Card } from "@/components/ui/card";
import { AppError } from "@/lib/api/http";
import { requireRole } from "@/lib/auth/guards";
import { getTestIntro } from "@/server/services/attempts";

export const metadata = { title: "Test instructions" };

const GUIDELINES = [
  "The timer runs on our servers. Refreshing the page or losing your connection does not pause or extend it.",
  "Your answers are saved automatically. If you get disconnected, reopen the test to continue where you left off.",
  "Use the question palette to jump between questions. “Mark for review” flags a question for you; marked questions are still evaluated.",
  "You can change or clear an answer any time before you submit or time runs out.",
  "When the time ends, your test is submitted automatically with the answers saved so far.",
  "Avoid switching tabs or refreshing unnecessarily. Do not close the window until you see your result.",
];

export default async function InstructionsPage({ params }: PageProps<"/tests/[id]/instructions">) {
  const user = await requireRole("STUDENT");
  const { id } = await params;
  const t = await getTestIntro(user, id).catch((e) => { if (e instanceof AppError && e.status === 404) return null; throw e; });
  if (!t) notFound();

  const facts = [
    { icon: Clock, label: "Duration", value: `${t.durationMinutes} minutes` },
    { icon: FileText, label: "Questions", value: t.questionCount },
    { icon: Target, label: "Maximum marks", value: t.totalMarks },
    { icon: MinusCircle, label: "Negative marking", value: t.negativePerWrong ? `−${t.negativePerWrong} per wrong answer` : "None" },
  ];

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <Link href={`/series/${t.series.slug}`} className="text-sm text-muted hover:text-foreground">← {t.series.title}</Link>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">{t.title}</h1>
      <p className="mt-1 text-muted">Read the instructions carefully before you begin.</p>

      <div className="mt-6 grid gap-3 sm:grid-cols-4">
        {facts.map(({ icon: Icon, label, value }) => (
          <Card key={label} className="p-4"><Icon className="size-4 text-brand" /><p className="mt-2 text-xs text-muted">{label}</p><p className="font-semibold">{value}</p></Card>
        ))}
      </div>

      <Card className="mt-6 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><ListChecks className="size-4 text-brand" />Marking scheme</h2>
        <ul className="mt-3 space-y-1.5 text-sm">
          <li><span className="font-medium text-success">Correct answer:</span> +{t.marksPerCorrect} mark{t.marksPerCorrect === 1 ? "" : "s"} (some questions may carry different marks)</li>
          <li><span className="font-medium text-danger">Wrong answer:</span> {t.negativePerWrong ? `−${t.negativePerWrong} mark${t.negativePerWrong === 1 ? "" : "s"}` : "no deduction"}</li>
          <li><span className="font-medium text-muted">Not attempted:</span> 0 marks</li>
          <li>Multiple-answer questions need <em>all</em> correct options and nothing else; there is no partial credit.</li>
        </ul>
        {t.sections.length > 1 && (
          <div className="mt-4 border-t border-border pt-3 text-sm">
            <p className="font-medium">Sections</p>
            <ul className="mt-1 text-muted">{t.sections.map((s) => <li key={s.name}>{s.name} — {s.questions} questions</li>)}</ul>
          </div>
        )}
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="font-semibold">General guidelines</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted">{GUIDELINES.map((g) => <li key={g}>{g}</li>)}</ul>
        {t.instructions && (<div className="mt-4 border-t border-border pt-3"><p className="text-sm font-medium">From the examiner</p><p className="mt-1 whitespace-pre-wrap text-sm text-muted">{t.instructions}</p></div>)}
      </Card>

      {t.resumeAttemptId && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"><AlertTriangle className="size-4" />You already have this test in progress. Resuming continues with the original timer.</p>
      )}
      <div className="mt-6 flex items-center justify-between gap-3">
        <p className="text-xs text-muted">The timer starts the moment you press the button.</p>
        <StartTestButton testId={t.id} allowed={t.allowed} resumeAttemptId={t.resumeAttemptId} seriesSlug={t.series.slug} />
      </div>
    </main>
  );
}
