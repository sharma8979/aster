import { notFound } from "next/navigation";
import { AppError } from "@/lib/api/http";
import { requireRole } from "@/lib/auth/guards";
import { formatINR } from "@/lib/razorpay-sig";
import { getReceipt } from "@/server/services/payments";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: PageProps<"/receipts/[id]">) {
  const user = await requireRole("STUDENT");
  const { id } = await params;
  const r = await getReceipt(user, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const seller = process.env.BUSINESS_NAME || "TestMaster";
  const address = process.env.BUSINESS_ADDRESS;
  const gstin = process.env.BUSINESS_GSTIN;
  return (
    <main className="mx-auto max-w-2xl p-6 print:p-0">
      <div className="rounded-xl border border-border bg-surface p-8 print:border-0">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-semibold">{seller}</h1>
            {address && <p className="mt-1 whitespace-pre-line text-sm text-muted">{address}</p>}
            {gstin && <p className="text-sm text-muted">GSTIN: {gstin}</p>}
          </div>
          <div className="text-right text-sm">
            <p className="font-semibold">Payment receipt</p>
            <p className="text-muted">{r.receiptNo}</p>
            <p className="text-muted">{r.issuedAt.toLocaleDateString("en-IN", { dateStyle: "long" })}</p>
          </div>
        </div>
        <dl className="mt-8 grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-muted">Billed to</dt><dd>{r.customer}<br /><span className="text-muted">{r.email}</span></dd>
          <dt className="text-muted">Item</dt><dd>{r.item}{r.validityDays ? ` (${r.validityDays} days access)` : " (lifetime access)"}</dd>
          <dt className="text-muted">Payment method</dt><dd>{r.method ?? "Online"}</dd>
          <dt className="text-muted">Payment id</dt><dd className="break-all">{r.paymentId ?? "-"}</dd>
        </dl>
        <div className="mt-8 border-t border-border pt-4 text-sm">
          <div className="flex justify-between"><span>Amount paid (inclusive of applicable taxes)</span><span className="tabular-nums">{formatINR(r.amountPaise)}</span></div>
          {r.refundedPaise > 0 && <div className="mt-1 flex justify-between text-danger"><span>Refunded</span><span className="tabular-nums">-{formatINR(r.refundedPaise)}</span></div>}
          <div className="mt-3 flex justify-between text-base font-semibold"><span>Net</span><span className="tabular-nums">{formatINR(r.amountPaise - r.refundedPaise)}</span></div>
        </div>
      </div>
      <div className="mt-4 text-center print:hidden"><PrintButton /></div>
    </main>
  );
}