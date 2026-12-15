import Link from "next/link";
import { SearchX } from "lucide-react";
import { CatalogueFrame } from "@/components/layout/catalogue-frame";
import { SeriesCard } from "@/components/marketing/series-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { listCategories, listSeries } from "@/server/services/catalogue";

export const metadata = { title: "Examinations" };

export default async function ExamsPage({ searchParams }: PageProps<"/exams">) {
  const { q: rawQ } = await searchParams;
  const q = (Array.isArray(rawQ) ? rawQ[0] : rawQ)?.trim().slice(0, 80);
  const [categories, results] = await Promise.all([listCategories(), q ? listSeries({ q }) : Promise.resolve([])]);

  return (
    <CatalogueFrame>
      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Examinations</h1>
        <form className="mt-5 flex max-w-lg gap-2">
          <input name="q" defaultValue={q} placeholder="Search exams or test series" aria-label="Search" className="h-10 flex-1 rounded-lg border border-border bg-surface px-3 text-sm" />
          <Button type="submit">Search</Button>
        </form>

        {q ? (
          <section className="mt-8">
            <h2 className="font-semibold">Results for “{q}” ({results.length})</h2>
            {results.length ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{results.map((s) => <SeriesCard key={s.id} s={s} />)}</div>
            ) : (
              <div className="mt-4"><EmptyState icon={SearchX} title="No matching test series" description="Try a different exam name, or browse a category below." /></div>
            )}
          </section>
        ) : null}

        <section className="mt-10">
          <h2 className="font-semibold">Browse by category</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <Link key={c.slug} href={`/exams/${c.slug}`}>
                <Card className="p-4 transition-all hover:-translate-y-0.5 hover:shadow-lg">
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted">{c.seriesCount} test series</p>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </CatalogueFrame>
  );
}
