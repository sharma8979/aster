import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Counter } from "@/components/marketing/counter";
import { requireRole } from "@/lib/auth/guards";
import { formatPrice } from "@/lib/utils";
import { getAdminOverview } from "@/server/services/overview";

export const metadata = { title: "Admin overview" };

const fmt = (d: Date) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(d);

export default async function AdminHome() {
  await requireRole("ADMIN");
  const o = await getAdminOverview();
  const stats = [
    { label: "Registered students", value: o.students },
    { label: "Examinations", value: o.exams },
    { label: "Test series", value: o.series },
    { label: "Published tests", value: o.publishedTests },
    { label: "Purchases", value: o.purchases },
    { label: "Test attempts", value: o.attempts },
  ];
  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-navy p-5 text-white lg:col-span-2">
          <p className="text-sm text-slate-400">Total revenue</p>
          <p className="mt-1 text-3xl font-semibold tracking-tight">{formatPrice(o.revenuePaise)}</p>
        </Card>
        {stats.map((s) => (
          <Card key={s.label} className="p-5"><p className="text-sm text-muted">{s.label}</p><p className="mt-1 text-3xl font-semibold tracking-tight"><Counter value={s.value} /></p></Card>
        ))}
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-semibold">Recent registrations</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            {o.recentUsers.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0"><p className="truncate font-medium">{u.name ?? u.email}</p><p className="truncate text-xs text-muted">{u.email}</p></div>
                <div className="shrink-0 text-right"><Badge tone={u.role === "STUDENT" ? "neutral" : "brand"}>{u.role}</Badge><p className="mt-1 text-xs text-muted">{fmt(u.createdAt)}</p></div>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">Recent transactions</h2>
          {o.recentPayments.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No transactions yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-sm">
              {o.recentPayments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0"><p className="truncate font-medium">{p.purchase.series.title}</p><p className="truncate text-xs text-muted">{p.purchase.user.email}</p></div>
                  <div className="shrink-0 text-right"><p className="font-medium">{formatPrice(p.amountPaise)}</p><Badge tone={p.status === "CAPTURED" ? "success" : p.status === "FAILED" ? "danger" : "warning"}>{p.status}</Badge></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Card className="mt-4 p-5">
        <h2 className="font-semibold">Attempt statistics</h2>
        {o.attemptsByStatus.length === 0 ? <p className="mt-3 text-sm text-muted">No attempts yet.</p> : (
          <div className="mt-3 flex flex-wrap gap-2">{o.attemptsByStatus.map((a) => <Badge key={a.status} tone="brand">{a.status}: {a.count}</Badge>)}</div>
        )}
      </Card>
    </main>
  );
}
