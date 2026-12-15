import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, FileText, Lock, MinusCircle, Target } from "lucide-react";
import { auth } from "@/auth";
import { CatalogueFrame } from "@/components/layout/catalogue-frame";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BuyButton } from "@/components/marketing/buy-button";
import { paymentsConfigured } from "@/lib/razorpay";
import { formatPrice } from "@/lib/utils";
import { getSeriesDetail } from "@/server/services/catalogue";
import { listPublishedPlans } from "@/server/services/passes";

export async function generateMetadata({ params }: PageProps<"/series/[slug]">) {
  const d = await getSeriesDetail((await params).slug);
  return { title: d?.summary.title ?? "Test series" };
}

export default async function SeriesPage({ params }: PageProps<"/series/[slug]">) {
  const { slug } = await params;
  const session = await auth();
  const detail = await getSeriesDetail(slug, session?.user ? { id: session.user.id, role: session.user.role } : undefined);
  if (!detail) notFound();
  const { summary: s, tests, owned, viaPass } = detail;
  const plans = s.isFree || owned ? [] : await listPublishedPlans();
  const cheapest = plans.length ? Math.min(...plans.map((p) => p.pricePaise)) : null;
  const firstOpen = tests.find((t) => t.accessible);

  const facts = [
    { icon: FileText, label: "Tests", value: s.testCount },
    { icon: FileText, label: "Total questions", value: s.totalQuestions },
    { icon: Clock, label: "Total duration", value: `${s.totalMinutes} min` },
    { icon: Target, label: "Maximum marks", value: s.totalMarks },
    { icon: MinusCircle, label: "Negative marking", value: s.negativeMarking ? `−${s.negativeMarking} per wrong answer` : "None" },
  ];

  return (
    <CatalogueFrame>
      <main className="mx-auto grid max-w-6xl gap-8 px-6 py-10 lg:grid-cols-[1fr_320px]">
        <div>
          <nav className="text-sm text-muted">
            <Link href="/exams" className="hover:text-foreground">Exams</Link> /{" "}
            <Link href={`/exams/${s.categorySlug}`} className="hover:text-foreground">{s.categoryName}</Link>
          </nav>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone="brand">{s.examName}</Badge>
            <Badge tone={s.difficulty === "EASY" ? "success" : s.difficulty === "HARD" ? "danger" : "warning"}>
              {s.difficulty[0] + s.difficulty.slice(1).toLowerCase()}
            </Badge>
            <Badge tone={s.isFree ? "success" : "neutral"}>{s.isFree ? "Free" : "Premium"}</Badge>
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">{s.title}</h1>
          {s.description && <p className="mt-2 text-muted">{s.description}</p>}

          <h2 className="mt-10 font-semibold">Tests in this series</h2>
          <ul className="mt-3 space-y-2">
            {tests.map((t, i) => {
              const open = t.accessible;
              return (
                <li key={t.id}>
                  <Card className="flex items-center justify-between gap-3 p-4">
                    <div>
                      <p className="font-medium">{i + 1}. {t.title.split("–").pop()?.trim()}</p>
                      <p className="text-xs text-muted">{t.questions} questions · {t.durationMinutes} min · {t.totalMarks} marks</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {open && session?.user ? (
                        <Button asChild size="sm"><Link href={`/tests/${t.id}/instructions`}>Start</Link></Button>
                      ) : open ? (
                        <Badge tone="success">{s.isFree ? "Free" : t.isFreePreview ? "Free preview" : "Unlocked"}</Badge>
                      ) : (
                        <Lock className="size-4 text-muted" aria-label="Locked" />
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </div>

        <aside>
          <Card className="sticky top-6 p-5">
            <p className="text-3xl font-semibold tracking-tight">{s.isFree ? "Free" : formatPrice(s.pricePaise)}</p>
            <dl className="mt-4 space-y-2.5 text-sm">
              {facts.map(({ icon: Icon, label, value }) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-2 text-muted"><Icon className="size-4" />{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            {session?.user ? (
              firstOpen && (s.isFree || owned) ? (
                <>
                  <Button asChild className="mt-5 w-full"><Link href={`/tests/${firstOpen.id}/instructions`}>{owned ? "Open your series" : "Start first test"}</Link></Button>
                  {viaPass && <p className="mt-3 text-center text-xs text-muted">Included in your All-Access Pass</p>}
                </>
              ) : (
                <>
                  {firstOpen && <Button asChild variant="secondary" className="mt-5 w-full"><Link href={`/tests/${firstOpen.id}/instructions`}>Try the free preview</Link></Button>}
                  {paymentsConfigured() ? <BuyButton seriesId={s.id} label={`Buy now · ${formatPrice(s.pricePaise)}`} prefill={{ name: session.user.name, email: session.user.email }} /> : <Button className="mt-3 w-full" disabled title="The store owner has not enabled payments yet">Payments not available yet</Button>}
                </>
              )
            ) : (
              <Button asChild className="mt-5 w-full">
                <Link href={`/login?callbackUrl=/series/${s.slug}`}>{s.isFree ? "Sign in to start" : "Sign in to buy"}</Link>
              </Button>
            )}
            {cheapest !== null && (
              <p className="mt-4 border-t border-border pt-3 text-center text-sm text-muted">
                Or unlock <strong className="text-foreground">every series</strong> with an <Link href="/pricing" className="text-brand underline">All-Access Pass</Link> from {formatPrice(cheapest)}.
              </p>
            )}
          </Card>
        </aside>
      </main>
    </CatalogueFrame>
  );
}
