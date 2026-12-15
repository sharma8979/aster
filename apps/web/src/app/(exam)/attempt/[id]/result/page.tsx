import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AlarmClock, Award, CheckCircle2, CircleSlash, Clock, Target, Trophy, XCircle } from "lucide-react";
import { Solutions } from "@/components/exam/solutions";
import { StartTestButton } from "@/components/marketing/start-test-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { AppError } from "@/lib/api/http";
import { requireRole } from "@/lib/auth/guards";
import type { Bucket } from "@/lib/evaluation";
import { MIN_COHORT_FOR_RANK } from "@/lib/evaluation";
import { getResultView } from "@/server/services/attempts";

export const metadata = { title: "Your result" };

const dur = (s: number) => `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function BreakdownTable({ title, rows }: { title: string; rows: Bucket[] }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <Table>
        <thead><tr><Th>{title.replace("By ", "")}</Th><Th>Score</Th><Th>Correct</Th><Th>Wrong</Th><Th>Skipped</Th><Th>Accuracy</Th><Th>Time</Th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.key}>
              <Td className="font-medium">{b.name}</Td>
              <Td>{num(b.score)} / {num(b.maxScore)}</Td><Td className="text-success">{b.correct}</Td><Td className="text-danger">{b.incorrect}</Td><Td>{b.total - b.attempted}</Td>
              <Td>{b.attempted ? `${Math.round((b.correct / b.attempted) * 100)}%` : "—"}</Td><Td>{dur(b.timeSeconds)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export default async function ResultPage({ params }: PageProps<"/attempt/[id]/result">) {
  const user = await requireRole("STUDENT");
  const { id } = await params;
  const v = await getResultView(user, id).catch((e) => {
    if (e instanceof AppError && e.code === "in_progress") redirect(`/attempt/${id}`); // no results before submission
    if (e instanceof AppError && e.status === 404) return null;
    throw e;
  });
  if (!v) notFound();
  const r = v.result;
  const breakdown = r.breakdown as unknown as { sections: Bucket[]; subjects: Bucket[]; topics: Bucket[] };

  const stats = [
    { icon: Target, label: "Accuracy", value: `${r.accuracy}%` },
    { icon: CheckCircle2, label: "Correct", value: r.correct, tone: "text-success" },
    { icon: XCircle, label: "Incorrect", value: r.incorrect, tone: "text-danger" },
    { icon: CircleSlash, label: "Unattempted", value: r.unattempted },
    { icon: Award, label: "Attempted", value: `${r.attempted} / ${r.attempted + r.unattempted}` },
    { icon: Clock, label: "Time taken", value: dur(r.timeTakenSeconds) },
  ];

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <Link href={`/series/${v.seriesSlug}`} className="text-sm text-muted hover:text-foreground">← {v.seriesTitle}</Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">{v.testTitle}</h1>
        {v.status === "AUTO_SUBMITTED" && <Badge tone="warning"><AlarmClock className="mr-1 size-3" />Auto-submitted when time ran out</Badge>}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-[1.2fr_2fr]">
        <Card className="bg-navy p-6 text-white">
          <p className="text-sm text-slate-400">Your score</p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">{num(r.score)}<span className="text-2xl text-slate-400"> / {num(r.maxScore)}</span></p>
          <p className="mt-2 text-lg text-brand-2">{r.percentage}%</p>
          <div className="mt-5 border-t border-white/10 pt-4 text-sm">
            {v.rank ? (
              <p className="flex items-center gap-2"><Trophy className="size-4 text-warning" />Rank <strong>{v.rank.rank}</strong> of {v.rank.outOf} · <strong>{v.rank.percentile}</strong> percentile</p>
            ) : (
              <p className="text-slate-400">Rank and percentile appear once at least {MIN_COHORT_FOR_RANK} students have taken this test.</p>
            )}
          </div>
        </Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {stats.map(({ icon: Icon, label, value, tone }) => (
            <Card key={label} className="p-4"><Icon className="size-4 text-brand" /><p className="mt-2 text-xs text-muted">{label}</p><p className={`text-xl font-semibold ${tone ?? ""}`}>{value}</p></Card>
          ))}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <StartTestButton testId={v.testId} allowed retake size="md" />
        <Button asChild variant="secondary"><Link href="/dashboard">Go to dashboard</Link></Button>
      </div>

      <section className="mt-10 space-y-6">
        <h2 className="text-xl font-semibold tracking-tight">Performance breakdown</h2>
        {breakdown.sections.length > 1 && <BreakdownTable title="By Section" rows={breakdown.sections} />}
        <BreakdownTable title="By Subject" rows={breakdown.subjects} />
        {breakdown.topics.length > 1 && <BreakdownTable title="By Topic" rows={breakdown.topics} />}
      </section>

      <section className="mt-10">
        <h2 className="mb-4 text-xl font-semibold tracking-tight">Solutions</h2>
        <Solutions items={v.solutions} />
      </section>
    </main>
  );
}
