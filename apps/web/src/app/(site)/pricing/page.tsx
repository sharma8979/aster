import Link from "next/link";
import { Check, Infinity as InfinityIcon } from "lucide-react";
import { auth } from "@/auth";
import { CatalogueFrame } from "@/components/layout/catalogue-frame";
import { BuyButton } from "@/components/marketing/buy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { checkCanBuyPass, durationLabel } from "@/lib/pass-rules";
import { paymentsConfigured } from "@/lib/razorpay";
import { formatPrice } from "@/lib/utils";
import { getMyPass, listPublishedPlans, myLivePasses, passCoverage } from "@/server/services/passes";

export const metadata = { title: "Pricing", description: "One All-Access Pass unlocks every test series on TestMaster." };
export const dynamic = "force-dynamic";

const fmt = (d: Date) => new Intl.DateTimeFormat("en-IN", { dateStyle: "long" }).format(d);

export default async function PricingPage() {
  const session = await auth();
  const uid = session?.user?.id;
  const [plans, cover, mine, live] = await Promise.all([listPublishedPlans(), passCoverage(), uid ? getMyPass(uid) : null, uid ? myLivePasses(uid) : []]);
  const canBuy = checkCanBuyPass(live, new Date());
  const payOn = paymentsConfigured();

  return (
    <CatalogueFrame>
      <main className="mx-auto max-w-6xl px-6 py-14">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-4xl font-semibold tracking-tight">One pass. Every exam.</h1>
          <p className="mt-3 text-muted">
            An All-Access Pass unlocks all {cover.series} test series ({cover.tests} tests across {cover.exams} exam{cover.exams === 1 ? "" : "s"}) and every series we add while it is active.
          </p>
        </div>

        {mine && (
          <div className="mx-auto mt-8 max-w-2xl rounded-xl border border-success/40 bg-success/5 p-4 text-center text-sm">
            You have an active <strong>{mine.plan}</strong> pass {mine.endsAt ? <>until <strong>{fmt(mine.endsAt)}</strong></> : <strong>(lifetime)</strong>}. Every test series is unlocked.
          </div>
        )}

        {plans.length === 0 ? (
          <Card className="mx-auto mt-10 max-w-xl p-8 text-center">
            <p className="font-medium">All-Access Passes are not on sale yet.</p>
            <p className="mt-1 text-sm text-muted">You can still buy individual test series.</p>
            <Button asChild className="mt-4"><Link href="/exams">Browse exams</Link></Button>
          </Card>
        ) : (
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => (
              <Card key={p.id} className={`flex flex-col p-6 ${p.highlight ? "border-brand ring-1 ring-brand/40" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">{p.name}</h2>
                  {p.highlight && <Badge tone="brand">Most popular</Badge>}
                </div>
                {p.description && <p className="mt-1 text-sm text-muted">{p.description}</p>}
                <p className="mt-4 flex items-baseline gap-1.5">
                  <span className="text-4xl font-semibold tracking-tight">{formatPrice(p.pricePaise)}</span>
                  <span className="text-sm text-muted">{p.durationDays === null ? "one time" : `/ ${durationLabel(p.durationDays)}`}</span>
                </p>
                <ul className="mt-5 flex-1 space-y-2 text-sm">
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />Every published test series</li>
                  <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />New series unlock automatically</li>
                  <li className="flex gap-2">{p.durationDays === null ? <InfinityIcon className="mt-0.5 size-4 shrink-0 text-success" /> : <Check className="mt-0.5 size-4 shrink-0 text-success" />}{durationLabel(p.durationDays)} access</li>
                  {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />{f}</li>)}
                </ul>
                {uid ? (
                  !canBuy.ok ? <Button className="mt-6 w-full" disabled title={canBuy.reason}>{mine ? "You have a pass" : "Not available"}</Button>
                    : payOn ? <BuyButton planId={p.id} label={`Get ${p.name} · ${formatPrice(p.pricePaise)}`} className="mt-6 w-full" prefill={{ name: session?.user?.name, email: session?.user?.email }} />
                    : <Button className="mt-6 w-full" disabled title="The store owner has not enabled payments yet">Payments not available yet</Button>
                ) : (
                  <Button asChild className="mt-6 w-full"><Link href="/login?callbackUrl=/pricing">Sign in to buy</Link></Button>
                )}
                {uid && !canBuy.ok && <p className="mt-2 text-xs text-muted">{canBuy.reason}</p>}
              </Card>
            ))}
          </div>
        )}

        <section className="mx-auto mt-16 max-w-3xl">
          <h2 className="text-xl font-semibold">Good to know</h2>
          <dl className="mt-4 divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface text-sm">
            {[
              ["What does the pass include?", "Every published test series and test, including ones added after you buy, for as long as the pass is active."],
              ["What if I already bought a series?", "You keep it for as long as that purchase gives you. The pass simply adds everything else."],
              ["What happens when the pass ends?", "Access to series you only had through the pass stops. Your attempts, results and analytics stay in your account, and series you bought individually stay unlocked."],
              ["Can I renew?", "Yes, in the last 14 days of an active pass. The new period starts when the current one ends, so no time is lost."],
            ].map(([q, a]) => <div key={q} className="p-4"><dt className="font-medium">{q}</dt><dd className="mt-1 text-muted">{a}</dd></div>)}
          </dl>
        </section>
      </main>
    </CatalogueFrame>
  );
}
