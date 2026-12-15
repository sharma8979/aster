import Link from "next/link";
import { ArrowRight, BarChart3, Check, Save, Search, ShieldCheck, Timer } from "lucide-react";
import { SiteHeader } from "@/components/layout/site-header";
import { Counter } from "@/components/marketing/counter";
import { Reveal } from "@/components/marketing/reveal";
import { SeriesCard } from "@/components/marketing/series-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { faqs, reasons } from "@/content/landing";
import { testimonials } from "@/content/testimonials";
import { getPlatformStats, listCategories, listSeries } from "@/server/services/catalogue";

const icons = { Timer, BarChart3, ShieldCheck, Save };

// Catalogue data changes at runtime and the build environment has no database, so never prerender this page.
export const dynamic = "force-dynamic";

export default async function Home() {
  const [categories, featured, free, premium, stats] = await Promise.all([
    listCategories(),
    listSeries({ take: 3 }),
    listSeries({ free: true, take: 3 }),
    listSeries({ free: false, take: 3 }),
    getPlatformStats(),
  ]);
  const statItems = [
    { label: "Students", value: stats.students },
    { label: "Published tests", value: stats.tests },
    { label: "Verified questions", value: stats.questions },
    { label: "Test series", value: stats.series },
  ];

  return (
    <>
      <SiteHeader dark />
      <main>
        {/* Hero */}
        <section className="bg-navy bg-[radial-gradient(70%_60%_at_50%_0%,rgba(99,102,241,0.45),transparent)] px-6 pb-24 pt-36 text-center text-white">
          <h1 className="mx-auto max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">Crack your exam with mock tests that feel real</h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-slate-300">Timed tests, instant solutions and analytics that show exactly where you lose marks.</p>
          <form action="/exams" className="mx-auto mt-8 flex max-w-xl items-center gap-2 rounded-xl bg-surface p-1.5 shadow-lg">
            <Search className="ml-3 size-5 shrink-0 text-muted" />
            <input name="q" aria-label="Search examinations" placeholder="Search SSC CGL, IBPS PO, UPSC…" className="h-10 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted" />
            <Button type="submit">Search</Button>
          </form>
        </section>

        {/* Categories */}
        <section className="mx-auto max-w-6xl px-6 py-16">
          <Reveal><h2 className="text-2xl font-semibold tracking-tight">Popular examination categories</h2></Reveal>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c, i) => (
              <Reveal key={c.slug} delay={i * 0.03}>
                <Link href={`/exams/${c.slug}`}>
                  <Card className="flex items-center justify-between p-4 transition-all hover:-translate-y-0.5 hover:shadow-lg">
                    <div>
                      <p className="font-medium">{c.name}</p>
                      <p className="text-xs text-muted">{c.seriesCount} test series</p>
                    </div>
                    <ArrowRight className="size-4 text-brand" />
                  </Card>
                </Link>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Featured / free / premium */}
        {[
          { title: "Featured test series", items: featured },
          { title: "Free mock tests", items: free },
          { title: "Premium test series", items: premium },
        ].filter((g) => g.items.length > 0).map((g) => (
          <section key={g.title} className="mx-auto max-w-6xl px-6 pb-14">
            <Reveal><h2 className="text-2xl font-semibold tracking-tight">{g.title}</h2></Reveal>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((s) => <Reveal key={s.id}><SeriesCard s={s} /></Reveal>)}
            </div>
          </section>
        ))}

        {/* Stats */}
        <section className="bg-navy py-14 text-white">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-6 text-center sm:grid-cols-4">
            {statItems.map((s) => (
              <div key={s.label}>
                <p className="text-4xl font-semibold tracking-tight"><Counter value={s.value} /></p>
                <p className="mt-1 text-sm text-slate-400">{s.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Why choose */}
        <section className="mx-auto max-w-6xl px-6 py-16">
          <Reveal><h2 className="text-2xl font-semibold tracking-tight">Why students choose TestMaster</h2></Reveal>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {reasons.map(({ icon, title, body }) => {
              const Icon = icons[icon];
              return (
                <Reveal key={title}>
                  <Card className="h-full p-5"><Icon className="size-6 text-brand" /><h3 className="mt-3 font-semibold">{title}</h3><p className="mt-1 text-sm text-muted">{body}</p></Card>
                </Reveal>
              );
            })}
          </div>
        </section>

        {/* Testimonials – only when real ones exist */}
        {testimonials.length > 0 && (
          <section className="mx-auto max-w-6xl px-6 pb-16">
            <h2 className="text-2xl font-semibold tracking-tight">What students say</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              {testimonials.map((t) => (
                <Card key={t.name} className="p-5"><p className="text-sm">“{t.quote}”</p><p className="mt-3 text-sm font-medium">{t.name}</p><p className="text-xs text-muted">{t.exam}</p></Card>
              ))}
            </div>
          </section>
        )}

        {/* Pricing */}
        <section id="pricing" className="mx-auto max-w-6xl scroll-mt-8 px-6 pb-16">
          <Reveal><h2 className="text-2xl font-semibold tracking-tight">Simple pricing</h2><p className="mt-1 text-muted">Buy a series once and keep it, or unlock every exam with an All-Access Pass.</p></Reveal>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {[
              { name: "Free", price: "₹0", points: ["Free tests in every category", "Instant results and solutions", "Basic performance analytics"], cta: "Start free", href: "/register", primary: false },
              { name: "Premium series", price: "Per series", points: ["Full-length mock test series", "Detailed solutions and section analysis", "Lifetime access to purchased series", "Secure Razorpay checkout"], cta: "Browse series", href: "/exams", primary: false },
              { name: "All-Access Pass", price: "All exams", points: ["Every published test series, now and later", "New series unlock automatically", "One simple price for the whole platform", "Choose monthly, yearly or lifetime"], cta: "See pass pricing", href: "/pricing", primary: true },
            ].map((p) => (
              <Reveal key={p.name}>
                <Card className={`h-full p-6 ${p.primary ? "border-brand ring-1 ring-brand/30" : ""}`}>
                  <h3 className="font-semibold">{p.name}</h3>
                  <p className="mt-2 text-3xl font-semibold tracking-tight">{p.price}</p>
                  <ul className="mt-4 space-y-2 text-sm">{p.points.map((x) => <li key={x} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />{x}</li>)}</ul>
                  <Button asChild variant={p.primary ? "default" : "secondary"} className="mt-6 w-full"><Link href={p.href}>{p.cta}</Link></Button>
                </Card>
              </Reveal>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-8 px-6 pb-20">
          <h2 className="text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
          <div className="mt-6 divide-y divide-border rounded-[var(--radius-card)] border border-border bg-surface">
            {faqs.map((f) => (
              <details key={f.q} className="group p-4">
                <summary className="flex cursor-pointer list-none items-center justify-between font-medium">
                  {f.q}<span className="text-muted transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-sm text-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
