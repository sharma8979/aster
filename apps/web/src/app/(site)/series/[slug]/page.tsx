import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, FileText, Lock, MinusCircle, Target } from "lucide-react";
import { auth } from "@/auth";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatPrice } from "@/lib/utils";
import { getSeriesDetail } from "@/server/services/catalogue";

export async function generateMetadata({ params }: PageProps<"/series/[slug]">) {
  const d = await getSeriesDetail((await params).slug);
  return { title: d?.summary.title ?? "Test series" };
}

export default async function SeriesPage({ params }: PageProps<"/series/[slug]">) {
  const { slug } = await params;
  const [detail, session] = await Promise.all([getSeriesDetail(slug), auth()]);
  if (!detail) notFound();
  const { summary: s, tests } = detail;

  const facts = [
    { icon: FileText, label: "Tests", value: s.testCount },
    { icon: FileText, label: "Total questions", value: s.totalQuestions },
    { icon: Clock, label: "Total duration", value: `${s.totalMinutes} min` },
    { icon: Target, label: "Maximum marks", value: s.totalMarks },
    { icon: MinusCircle, label: "Negative marking", value: s.negativeMarking ? `−${s.negativeMarking} per wrong answer` : "None" },
  ];

  return (
    <>
      <SiteHeader />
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
              const open = s.isFree || t.isFreePreview;
              return (
                <li key={t.id}>
                  <Card className="flex items-center justify-between gap-3 p-4">
                    <div>
                      <p className="font-medium">{i + 1}. {t.title.split("–").pop()?.trim()}</p>
                      <p className="text-xs text-muted">{t.questions} questions · {t.durationMinutes} min · {t.totalMarks} marks</p>
                    </div>
                    {open ? (
                      <Badge tone="success">{s.isFree ? "Free" : "Free preview"}</Badge>
                    ) : (
                      <Lock className="size-4 text-muted" aria-label="Locked" />
                    )}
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
              <Button className="mt-5 w-full" disabled title="Test attempts and checkout arrive in later phases">
                {s.isFree ? "Start test (coming soon)" : "Buy now (coming soon)"}
              </Button>
            ) : (
              <Button asChild className="mt-5 w-full">
                <Link href={`/login?callbackUrl=/series/${s.slug}`}>{s.isFree ? "Sign in to start" : "Sign in to buy"}</Link>
              </Button>
            )}
          </Card>
        </aside>
      </main>
    </>
  );
}
