import { DayBars } from "@/components/analytics/charts";
import { PageHeader } from "@/components/admin/page-header";
import { Card } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { getAdminAnalytics } from "@/server/services/analytics";

export const metadata = { title: "Analytics · Admin" };

export default async function AdminAnalyticsPage() {
  const user = await requireRole("ADMIN");
  const showRevenue = user.role === "SUPER_ADMIN";
  const a = await getAdminAnalytics();
  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Analytics" description={`Platform activity over the last ${a.days} days and content quality signals.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5"><h2 className="mb-2 font-semibold">Test attempts per day</h2><DayBars data={a.attemptsPerDay} label="Attempts" /></Card>
        <Card className="p-5"><h2 className="mb-2 font-semibold">New students per day</h2><DayBars data={a.signupsPerDay} label="New students" /></Card>
        {showRevenue && <Card className="p-5 lg:col-span-2"><h2 className="mb-2 font-semibold">Revenue per day (₹)</h2><DayBars data={a.revenuePerDay} label="Revenue" prefix="₹" /></Card>}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 font-semibold">Most attempted tests</h2>
          <Table><thead><tr><Th>Test</Th><Th>Attempts</Th><Th>Avg score</Th></tr></thead><tbody>
            {a.topTests.map((t) => <tr key={t.title}><Td>{t.title}</Td><Td className="tabular-nums">{t.attempts}</Td><Td className="tabular-nums">{t.avgPercentage == null ? "-" : `${t.avgPercentage}%`}</Td></tr>)}
            {a.topTests.length === 0 && <tr><Td colSpan={3} className="py-6 text-center text-muted">No attempts yet.</Td></tr>}
          </tbody></Table>
        </div>
        <div>
          <h2 className="mb-2 font-semibold">Hardest questions</h2>
          <p className="mb-2 text-xs text-muted">Lowest % correct among students who answered (min 5). Very low values can indicate a wrong answer key.</p>
          <Table><thead><tr><Th>Question</Th><Th>Answered</Th><Th>Correct</Th></tr></thead><tbody>
            {a.hardestQuestions.map((q) => <tr key={q.id}><Td className="max-w-xs"><p className="line-clamp-2">{q.statement}</p></Td><Td className="tabular-nums">{q.answered}</Td><Td className="tabular-nums">{q.correctPct}%</Td></tr>)}
            {a.hardestQuestions.length === 0 && <tr><Td colSpan={3} className="py-6 text-center text-muted">Not enough answers yet.</Td></tr>}
          </tbody></Table>
        </div>
      </div>
    </main>
  );
}