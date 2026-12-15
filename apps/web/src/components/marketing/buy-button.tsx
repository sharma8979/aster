"use client";

import Script from "next/script";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, api, describeError } from "@/lib/api/client";

type Checkout = { keyId: string; orderId: string; amount: number; currency: string; name: string; description: string };
type RzpResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open(): void; on(ev: string, cb: (r: { error?: { description?: string } }) => void): void } } }

/** Opens Razorpay Checkout for a paid series. Amount and order come from the server; the browser only relays the result for verification. */
export function BuyButton({ seriesId, planId, label, prefill, className }: { seriesId?: string; planId?: string; label: string; prefill?: { name?: string | null; email?: string | null }; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  async function buy() {
    if (!window.Razorpay) return toast.error("Payment window is still loading - try again in a moment");
    setBusy(true);
    let checkout: Checkout;
    try {
      checkout = await api<Checkout>("POST", planId ? `/api/plans/${planId}/checkout` : `/api/series/${seriesId}/checkout`);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.status === 409) { toast.info(e.message); router.refresh(); return; }
      return toast.error(describeError(e));
    }
    const rzp = new window.Razorpay!({
      key: checkout.keyId, order_id: checkout.orderId, amount: checkout.amount, currency: checkout.currency, name: checkout.name, description: checkout.description,
      prefill: { name: prefill?.name ?? undefined, email: prefill?.email ?? undefined },
      theme: { color: "#4f46e5" },
      modal: { ondismiss: () => setBusy(false) },
      handler: async (r: RzpResponse) => {
        try {
          await api("POST", "/api/payments/verify", r);
          toast.success(planId ? "Payment successful - your All-Access Pass is active" : "Payment successful - your series is unlocked");
          if (planId) router.push("/dashboard/purchases"); else router.refresh();
        } catch (e) {
          // The webhook can still complete the purchase even if this call fails; tell the user honestly.
          toast.error(`${describeError(e)}. If you were charged, access appears within a minute - check My purchases.`);
        } finally {
          setBusy(false);
        }
      },
    });
    rzp.on("payment.failed", (r) => { toast.error(r.error?.description ?? "Payment failed"); setBusy(false); });
    rzp.open();
  }

  return (
    <>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload" onLoad={() => setReady(true)} />
      <Button className={className ?? "mt-3 w-full"} onClick={buy} disabled={busy || !ready}>{busy ? "Processing…" : ready ? label : "Loading payment…"}</Button>
    </>
  );
}