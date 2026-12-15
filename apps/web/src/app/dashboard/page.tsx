import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Counter } from "@/components/marketing/counter";
import { requireRole } from "@/lib/auth/guards";
import { getStudentOverview } from "@/server/services/overview";

export const metadata = { title: "Dashboard" };

const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);

export default async function StudentDashboard() {
  const user = await requireRole("STUDENT");
  if (user.role !== "STUDENT") redirect("/admin"); // login lands everyone on /dashboard
  const o = await getStudentOverview(user.id);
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
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-5"><p className="text-sm text-muted">{c.label}</p><p className="mt-1 text-3xl font-semibold tracking-tight">{c.node}</p></Card>
        ))}
      </div>
      {o.attempts === 0 && (
        <div className="mt-8">
          <EmptyState icon={ClipboardList} title="No tests attempted yet" description="Take your first free mock test to unlock performance analytics."
            action={<Button asChild><Link href="/exams">Browse exams</Link></Button>} />
        </div>
      )}
    </main>
  );
}
