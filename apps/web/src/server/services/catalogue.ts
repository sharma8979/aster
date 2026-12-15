import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { canStartTest } from "@/lib/access";
import { isStaff, type AppRole } from "@/lib/auth/rbac";
import { hasActivePass } from "@/server/services/passes";

const seriesInclude = {
  examination: { select: { name: true, slug: true, category: { select: { name: true, slug: true } } } },
  tests: {
    where: { status: "PUBLISHED" },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true, title: true, durationMinutes: true, totalMarks: true, defaultNegative: true, isFreePreview: true,
      _count: { select: { questions: true } },
    },
  },
} satisfies Prisma.TestSeriesInclude;

type SeriesRow = Prisma.TestSeriesGetPayload<{ include: typeof seriesInclude }>;

export type SeriesSummary = {
  id: string; slug: string; title: string; description: string | null; difficulty: "EASY" | "MEDIUM" | "HARD";
  isFree: boolean; pricePaise: number; examName: string; examSlug: string; categoryName: string; categorySlug: string;
  testCount: number; totalQuestions: number; totalMarks: number; totalMinutes: number; negativeMarking: number;
};

function summarize(s: SeriesRow): SeriesSummary {
  return {
    id: s.id, slug: s.slug, title: s.title, description: s.description, difficulty: s.difficulty,
    isFree: s.isFree, pricePaise: s.pricePaise,
    examName: s.examination.name, examSlug: s.examination.slug,
    categoryName: s.examination.category.name, categorySlug: s.examination.category.slug,
    testCount: s.tests.length,
    totalQuestions: s.tests.reduce((n, t) => n + t._count.questions, 0),
    totalMarks: s.tests.reduce((n, t) => n + Number(t.totalMarks), 0),
    totalMinutes: s.tests.reduce((n, t) => n + t.durationMinutes, 0),
    negativeMarking: Number(s.tests[0]?.defaultNegative ?? 0),
  };
}

const published = { status: "PUBLISHED", examination: { status: "PUBLISHED", category: { status: "PUBLISHED" } } } as const;

export async function listSeries(opts: { free?: boolean; q?: string; categorySlug?: string; take?: number } = {}) {
  const rows = await prisma.testSeries.findMany({
    where: {
      ...published,
      ...(opts.free !== undefined && { isFree: opts.free }),
      ...(opts.categorySlug && { examination: { status: "PUBLISHED", category: { slug: opts.categorySlug, status: "PUBLISHED" } } }),
      ...(opts.q && {
        OR: [
          { title: { contains: opts.q, mode: "insensitive" } },
          { examination: { name: { contains: opts.q, mode: "insensitive" } } },
        ],
      }),
    },
    include: seriesInclude,
    orderBy: { publishedAt: "desc" },
    take: opts.take ?? 50,
  });
  return rows.map(summarize);
}

export async function getSeriesDetail(slug: string, viewer?: { id: string; role: AppRole }) {
  const row = await prisma.testSeries.findFirst({ where: { slug, ...published }, include: seriesInclude });
  if (!row) return null;
  const now = new Date();
  const [ownedSeries, viaPass] = viewer
    ? await Promise.all([
        prisma.entitlement.findFirst({ where: { userId: viewer.id, seriesId: row.id, status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } }),
        hasActivePass(viewer.id, now),
      ])
    : [null, false];
  const owned = !!ownedSeries || viaPass;
  const staff = isStaff(viewer?.role);
  return {
    summary: summarize(row), owned, viaPass: viaPass && !ownedSeries,
    tests: row.tests.map((t) => ({
      id: t.id, title: t.title, durationMinutes: t.durationMinutes, questions: t._count.questions,
      totalMarks: Number(t.totalMarks), isFreePreview: t.isFreePreview,
      accessible: canStartTest({ seriesIsFree: row.isFree, testIsFreePreview: t.isFreePreview, hasEntitlement: owned, isStaff: staff }),
    })),
  };
}

export async function listCategories() {
  const cats = await prisma.examCategory.findMany({
    where: { status: "PUBLISHED" }, orderBy: { sortOrder: "asc" },
    select: { slug: true, name: true, description: true, examinations: { where: { status: "PUBLISHED" }, select: { _count: { select: { testSeries: { where: { status: "PUBLISHED" } } } } } } },
  });
  return cats.map((c) => ({
    slug: c.slug, name: c.name, description: c.description,
    seriesCount: c.examinations.reduce((n, e) => n + e._count.testSeries, 0),
  }));
}

export async function getCategory(slug: string) {
  return prisma.examCategory.findFirst({ where: { slug, status: "PUBLISHED" }, select: { slug: true, name: true, description: true } });
}

export async function getPlatformStats() {
  const [students, tests, questions, series] = await Promise.all([
    prisma.user.count({ where: { role: "STUDENT" } }),
    prisma.test.count({ where: { status: "PUBLISHED" } }),
    prisma.question.count({ where: { status: "APPROVED" } }),
    prisma.testSeries.count({ where: { status: "PUBLISHED" } }),
  ]);
  return { students, tests, questions, series };
}
