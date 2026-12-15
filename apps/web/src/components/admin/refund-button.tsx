"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";
import { formatINR } from "@/lib/razorpay-sig";

export function RefundButton({ paymentId, remainingPaise }: { paymentId: string; remainingPaise: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rupees, setRupees] = useState(String(remainingPaise / 100));
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const paise = Math.round(Number(rupees) * 100);
  const valid = paise > 0 && paise <= remainingPaise && reason.trim().length >= 3;

  const run = () => start(async () => {
    try {
      await api("POST", `/api/admin/payments/${paymentId}/refund`, { amountPaise: paise, reason: reason.trim() });
      toast.success(`Refunded ${formatINR(paise)}`);
      setOpen(false); router.refresh();
    } catch (e) { toast.error(describeError(e)); }
  });

  return (
    <>
      <Button size="sm" variant="danger" onClick={() => setOpen(true)}>Refund</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Refund payment">
        <p className="text-sm text-muted">Up to {formatINR(remainingPaise)} can be refunded. A full refund revokes the student&apos;s access.</p>
        <label className="mt-4 block text-sm font-medium">Amount (₹)<Input type="number" min="0.01" step="0.01" value={rupees} onChange={(e) => setRupees(e.target.value)} className="mt-1" /></label>
        <label className="mt-3 block text-sm font-medium">Reason<Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown in the audit log" className="mt-1" /></label>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="danger" disabled={!valid || pending} onClick={run}>{pending ? "Refunding…" : `Refund ${valid ? formatINR(paise) : ""}`}</Button>
        </div>
      </Modal>
    </>
  );
}