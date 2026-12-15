import Link from "next/link";
import { AlertTriangle, BarChart3, CheckCircle2, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { HBars, TrendChart } from "@/components/analytics/charts";
import { formatDuration, WEAK_BELOW } from "@/lib/analytics";
import { requireRole } from "@/lib/auth/guards";
import { getStudentAnalytics } from "@/server/services/analytics";

export const metadata = { title: "Analytics" };
const pct = (v: number | null) => (v == null ? "-" : `${v}%`);
const ICON = { warning: AlertTriangle, info: Info, success: CheckCircle2 } as const;
const TONE = { warning: "text-amber-700 bg-warning/10", info: "text-brand bg-brand/10", success: "text-success bg-success/10" } as const;

export default async function AnalyticsPage() {
  const user = await requireRole("STUDENT");
  const a = await getStudentAnalytics(user.id);
  const s = a.summary;

  if (s.attempts === 0) {
    return (
      <main className="mx-auto max-w-5xl p-6 lg:p-10">
        <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
        <div className="mt-8"><EmptyState icon={BarChart3} title="No results to analyse yet" description="Finish a test and your score trend, strengths and weak topics appear here." action={<Button asChild><Link href="/exams">Browse exams</Link></Button>} /></div>
      </main>
    );
  }

  const tiles = [
    ["Tests taken", String(s.attempts)], ["Average score", pct(s.avgPercentage)], ["Best score", pct(s.bestPercentage)],
    ["Latest vs previous", s.deltaVsPrevious == null ? "-" : `${s.deltaVsPrevious > 0 ? "+" : ""}${s.deltaVsPrevious} pts`],
    ["Overall accuracy", pct(s.overallAccuracy)], ["Time practised", `${s.hoursPracticed} h`],
  ];

  return (
    <main className="mx-auto max-w-5xl p-6 lg:p-10">
      <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
      <p className="mt-1 text-muted">Based on your last {s.attempts} completed test{s.attempts === 1 ? "" : "s"}.</p>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-3">
        {tiles.map(([l, v]) => <Card key={l} className="p-4"><p className="text-sm text-muted">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p></Card>)}
      </div>

      <Card className="mt-6 p-5">
        <h2 className="text-lg font-semibold">Recommended next steps</h2>
        <ul className="mt-3 space-y-3">
          {a.recommendations.map((r) => {
            const Icon = ICON[r.tone];
            return (
              <li key={r.id} className="flex gap-3">
                <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ${TONE[r.tone]}`}><Icon className="size-4" /></span>
                <div><p className="font-medium">{r.title}</p><p className="text-sm text-muted">{r.detail}</p></div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="mt-6 p-5">
        <h2 className="text-lg font-semibold">Score trend</h2>
        <p className="mb-2 text-sm text-muted">Score is marks earned including negatives; accuracy is correct answers out of attempted.</p>
        <TrendChart data={a.trend} />
      </Card>

      {a.subjects.length > 0 && (
        <Card className="mt-6 p-5">
          <h2 className="text-lg font-semibold">Accuracy by subject</h2>
          <p className="mb-2 text-sm text-muted">Lowest first. The dashed line marks {WEAK_BELOW}%, below which a topic counts as weak.</p>
          <HBars label="Bar chart of accuracy percentage per subject" threshold={{ value: WEAK_BELOW, label: `${WEAK_BELOW}%` }}
            data={a.subjects.map((x) => ({ name: x.name, value: x.accuracy, detail: `${x.correct}/${x.attempted} correct · ${x.avgSeconds ?? "-"}s per question` }))} />
        </Card>
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-lg font-semibold">Weak topics</h2>
          {a.weak.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing below {WEAK_BELOW}% with enough questions yet.</p> : (
            <ul className="mt-3 divide-y divide-border">
              {a.weak.slice(0, 8).map((t) => <li key={t.key} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{t.name}<span className="block text-xs text-muted">{t.parent} · {t.attempted} questions</span></span><Badge tone="danger">{t.accuracy}%</Badge></li>)}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <h2 className="text-lg font-semibold">Strong topics</h2>
          {a.strong.length === 0 ? <p className="mt-2 text-sm text-muted">Topics at 80%+ will show up here.</p> : (
            <ul className="mt-3 divide-y divide-border">
              {a.strong.slice(0, 8).map((t) => <li key={t.key} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{t.name}<span className="block text-xs text-muted">{t.parent} · {t.attempted} questions</span></span><Badge tone="success">{t.accuracy}%</Badge></li>)}
            </ul>
          )}
        </Card>
      </div>
      <p className="mt-4 text-xs text-muted">Topics need at least 5 attempted questions before they are judged. Average time per question: {formatDuration(s.avgSecondsPerQuestion)}.</p>
    </main>
  );
}