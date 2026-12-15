import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Counter } from "@/components/marketing/counter";
import { requireRole } from "@/lib/auth/guards";
import { getStudentOverview } from "@/server/services/overview";
import { listAttempts } from "@/server/services/attempts";
import { getMyPass } from "@/server/services/passes";

export const metadata = { title: "Dashboard" };

const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);

export default async function StudentDashboard() {
  const user = await requireRole("STUDENT");
  if (user.role !== "STUDENT") redirect("/admin"); // login lands everyone on /dashboard
  const [o, recent, pass] = await Promise.all([getStudentOverview(user.id), listAttempts(user, 10), getMyPass(user.id)]);
  const cards = [
    { label: "Tests attempted", node: <Counter value={o.attempts} /> },
    { label: "Average score", node: pct(o.avgScore) },
    { label: "Best score", node: pct(o.best) },
    { label: "Average accuracy", node: pct(o.avgAccuracy) },
  ];
  return (
    <main className="mx-auto max-w-5xl p-6 lg:p-10">
      <h1 className="text-2xl font-semibold tracking-tight">Hi, {user.name?.split(" ")[0] ?? "there"} 👋</h1>
      <p className="mt-1 text-muted">Here is how your preparation is going.</p>
      <Card className={`mt-6 flex flex-wrap items-center justify-between gap-3 p-4 ${pass ? "border-success/40 bg-success/5" : ""}`}>
        {pass ? (
          <>
            <p className="text-sm"><strong>All-Access Pass active</strong> — {pass.plan}. Every test series is unlocked{pass.endsAt ? ` until ${pass.endsAt.toLocaleDateString("en-IN", { dateStyle: "long" })}` : " (lifetime)"}.</p>
            <Button asChild size="sm" variant="secondary"><Link href="/exams">Browse exams</Link></Button>
          </>
        ) : (
          <>
            <p className="text-sm"><strong>Unlock every exam with one pass.</strong> <span className="text-muted">All current and future test series, one price.</span></p>
            <Button asChild size="sm"><Link href="/pricing">See pass pricing</Link></Button>
          </>
        )}
      </Card>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-5"><p className="text-sm text-muted">{c.label}</p><p className="mt-1 text-3xl font-semibold tracking-tight">{c.node}</p></Card>
        ))}
      </div>
      {recent.length > 0 && (
        <section className="mt-8" aria-labelledby="recent-h">
          <h2 id="recent-h" className="text-lg font-semibold">Recent attempts</h2>
          <Card className="mt-3 divide-y divide-border">
            {recent.map((a) => {
              const live = a.status === "IN_PROGRESS" && !a.expired;
              return (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-medium">{a.testTitle}</p>
                    <p className="text-xs text-muted">{a.startedAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    {a.result && <span className="tabular-nums">{a.result.score} / {a.result.maxScore} <span className="text-muted">({a.result.percentage.toFixed(1)}%)</span></span>}
                    {live ? <Button asChild size="sm"><Link href={`/attempt/${a.id}`}>Resume</Link></Button>
                      : a.result ? <Button asChild size="sm" variant="outline"><Link href={`/attempt/${a.id}/result`}>View result</Link></Button>
                      : <span className="text-muted">Processing…</span>}
                  </div>
                </div>
              );
            })}
          </Card>
        </section>
      )}
      {o.attempts === 0 && (
        <div className="mt-8">
          <EmptyState icon={ClipboardList} title="No tests attempted yet" description="Take your first free mock test to unlock performance analytics."
            action={<Button asChild><Link href="/exams">Browse exams</Link></Button>} />
        </div>
      )}
    </main>
  );
}
