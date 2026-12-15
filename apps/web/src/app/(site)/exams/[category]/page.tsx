import { notFound } from "next/navigation";
import { Library } from "lucide-react";
import { CatalogueFrame } from "@/components/layout/catalogue-frame";
import { SeriesCard } from "@/components/marketing/series-card";
import { EmptyState } from "@/components/ui/empty-state";
import { getCategory, listSeries } from "@/server/services/catalogue";

export async function generateMetadata({ params }: PageProps<"/exams/[category]">) {
  const cat = await getCategory((await params).category);
  return { title: cat?.name ?? "Examinations" };
}

export default async function CategoryPage({ params }: PageProps<"/exams/[category]">) {
  const { category } = await params;
  const cat = await getCategory(category);
  if (!cat) notFound();
  const series = await listSeries({ categorySlug: cat.slug });

  return (
    <CatalogueFrame>
      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{cat.name}</h1>
        {cat.description && <p className="mt-2 max-w-2xl text-muted">{cat.description}</p>}
        <div className="mt-8">
          {series.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{series.map((s) => <SeriesCard key={s.id} s={s} />)}</div>
          ) : (
            <EmptyState icon={Library} title="No test series yet" description="Tests for this category are being prepared. Check back soon." />
          )}
        </div>
      </main>
    </CatalogueFrame>
  );
}
