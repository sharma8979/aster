import { PageHeader } from "@/components/admin/page-header";
import { CreateWizard, type WizardTree } from "@/components/admin/create-wizard";
import { requireRole } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";

export const metadata = { title: "Create · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CreatePage({ searchParams }: PageProps<"/admin/new">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const goal = (["exam", "series", "test"] as const).find((g) => g === one(sp.goal)) ?? "test";
  const cats = await prisma.examCategory.findMany({
    where: { status: { not: "ARCHIVED" } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true, name: true, status: true,
      examinations: {
        where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" },
        select: { id: true, name: true, status: true, testSeries: { where: { status: { not: "ARCHIVED" } }, orderBy: { title: "asc" }, select: { id: true, title: true } } },
      },
    },
  });
  const tree: WizardTree = cats.map((c) => ({ id: c.id, name: c.name, status: c.status, examinations: c.examinations.map((e) => ({ id: e.id, name: e.name, status: e.status, series: e.testSeries })) }));
  return (
    <main className="mx-auto max-w-3xl p-6 lg:p-10">
      <PageHeader title="Create" description="Create an examination, a test series or a test. For each level above it, pick something that already exists or create it on the spot." />
      <CreateWizard key={goal} tree={tree} initialGoal={goal} />
    </main>
  );
}
