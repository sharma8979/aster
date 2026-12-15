import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireRole } from "@/lib/auth/guards";
import { formatINR } from "@/lib/razorpay-sig";
import { listMyPurchases } from "@/server/services/payments";

export const metadata = { title: "My purchases" };

export default async function PurchasesPage() {
  const user = await requireRole("STUDENT");
  const rows = await listMyPurchases(user.id);
  return (
    <main className="mx-auto max-w-4xl p-6 lg:p-10">
      <h1 className="text-2xl font-semibold tracking-tight">My purchases</h1>
      <p className="mt-1 text-muted">Everything you have bought, with printable receipts.</p>
      {rows.length === 0 ? (
        <div className="mt-8"><EmptyState icon={ShoppingBag} title="No purchases yet" description="Premium test series you buy will appear here." action={<Button asChild><Link href="/exams">Browse exams</Link></Button>} /></div>
      ) : (
        <Card className="mt-6 divide-y divide-border">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                {r.kind === "pass"
                  ? <Link href="/pricing" className="font-medium hover:underline">{r.seriesTitle} <Badge tone="brand" className="ml-1">All-Access Pass</Badge></Link>
                  : <Link href={`/series/${r.seriesSlug}`} className="font-medium hover:underline">{r.seriesTitle}</Link>}
                <p className="text-xs text-muted">{r.createdAt.toLocaleDateString("en-IN", { dateStyle: "medium" })} · {r.receiptNo}</p>
              </div>
              <div className="flex items-center gap-3 text-sm">
                <span className="tabular-nums">{formatINR(r.amountPaise)}</span>
                {r.status === "REFUNDED" ? <Badge tone="warning">refunded</Badge> : r.refundedPaise > 0 ? <Badge tone="warning">{formatINR(r.refundedPaise)} refunded</Badge> : <Badge tone="success">paid</Badge>}
                <Button asChild size="sm" variant="outline"><Link href={`/receipts/${r.id}`}>Receipt</Link></Button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </main>
  );
}