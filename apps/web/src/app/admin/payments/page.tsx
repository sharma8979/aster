import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { RefundButton } from "@/components/admin/refund-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { hasMinRole } from "@/lib/auth/rbac";
import { formatINR } from "@/lib/razorpay-sig";
import { paymentListQuery } from "@/lib/validation/payment";
import { listPayments } from "@/server/services/payments";

export const metadata = { title: "Payments · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const TONE = { CREATED: "neutral", PENDING: "neutral", CAPTURED: "success", FAILED: "danger", REFUNDED: "warning", PARTIALLY_REFUNDED: "warning" } as const;

export default async function PaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  const user = await requireRole("SUPER_ADMIN");
  const canRefund = hasMinRole(user.role, "SUPER_ADMIN");
  const sp = await searchParams;
  const parsed = paymentListQuery.safeParse({ page: one(sp.page), status: one(sp.status) || undefined, pageSize: 20 });
  const f = parsed.success ? parsed.data : paymentListQuery.parse({});
  const list = await listPayments(f);
  const stats = [["Paid orders", String(list.summary.paidCount)], ["Gross", formatINR(list.summary.grossPaise)], ["Refunded", formatINR(list.summary.refundedPaise)], ["Net revenue", formatINR(list.summary.netPaise)]];

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Payments" description="Razorpay orders, captures and refunds. Money movements are audit-logged." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(([l, v]) => <Card key={l} className="p-4"><p className="text-sm text-muted">{l}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p></Card>)}
      </div>
      <form className="mb-4 flex gap-2">
        <Select name="status" defaultValue={f.status ?? ""} className="w-48"><option value="">All statuses</option>{["CAPTURED", "FAILED", "CREATED", "PARTIALLY_REFUNDED", "REFUNDED"].map((s) => <option key={s}>{s}</option>)}</Select>
        <Button variant="secondary" type="submit">Filter</Button>
      </form>
      <Table>
        <thead><tr><Th>Date</Th><Th>Student</Th><Th>Series</Th><Th>Amount</Th><Th>Status</Th><Th>Receipt</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {list.items.map((p) => (
            <tr key={p.id}>
              <Td className="text-xs text-muted">{p.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</Td>
              <Td className="text-xs">{p.email}</Td>
              <Td className="max-w-[14rem] truncate">{p.series}</Td>
              <Td className="tabular-nums">{formatINR(p.amountPaise)}{p.refundedPaise > 0 && <span className="block text-xs text-danger">-{formatINR(p.refundedPaise)}</span>}</Td>
              <Td><Badge tone={TONE[p.status]}>{p.status.replace("_", " ").toLowerCase()}</Badge>{p.failureReason && <p className="mt-1 max-w-[12rem] text-xs text-danger">{p.failureReason}</p>}</Td>
              <Td className="text-xs">{p.receiptNo ?? "-"}</Td>
              <Td className="text-right">{canRefund && (p.status === "CAPTURED" || p.status === "PARTIALLY_REFUNDED") && <RefundButton paymentId={p.id} remainingPaise={p.amountPaise - p.refundedPaise} />}</Td>
            </tr>
          ))}
          {list.items.length === 0 && <tr><Td colSpan={7} className="py-8 text-center text-muted">No payments yet.</Td></tr>}
        </tbody>
      </Table>
      <Pagination page={list.page} totalPages={list.totalPages} total={list.total} basePath="/admin/payments" params={{ status: f.status }} />
    </main>
  );
}
