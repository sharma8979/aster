import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { badRequest, conflict, notFound, page } from "@/lib/api/http";
import { slugify } from "@/lib/slug";
import type { CategoryCreate, ExaminationCreate, SeriesCreate } from "@/lib/validation/catalogue";

type Actor = { id: string };
type Paging = { page: number; pageSize: number; q?: string };

const skip = (p: Paging) => (p.page - 1) * p.pageSize;

async function uniqueSlug(model: "examCategory" | "examination" | "testSeries", wanted: string, ignoreId?: string) {
  let slug = wanted || "item";
  for (let i = 2; ; i++) {
    const existing = await (prisma[model] as unknown as { findUnique: (a: object) => Promise<{ id: string } | null> }).findUnique({ where: { slug } });
    if (!existing || existing.id === ignoreId) return slug;
    slug = `${wanted}-${i}`;
  }
}

// ───────── Categories ─────────
export async function listCategories(p: Paging) {
  const where: Prisma.ExamCategoryWhereInput = p.q ? { name: { contains: p.q, mode: "insensitive" } } : {};
  const [items, total] = await Promise.all([
    prisma.examCategory.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], skip: skip(p), take: p.pageSize, include: { _count: { select: { examinations: true } } } }),
    prisma.examCategory.count({ where }),
  ]);
  return page(items, total, p);
}

export async function createCategory(actor: Actor, input: CategoryCreate) {
  const slug = await uniqueSlug("examCategory", input.slug ?? slugify(input.name));
  return prisma.$transaction(async (tx) => {
    const row = await tx.examCategory.create({ data: { ...input, slug } });
    await audit(actor.id, "category.create", "ExamCategory", row.id, { name: row.name }, tx);
    return row;
  });
}

export async function updateCategory(actor: Actor, id: string, input: Partial<CategoryCreate>) {
  if (input.slug) input.slug = await uniqueSlug("examCategory", input.slug, id);
  return prisma.$transaction(async (tx) => {
    const row = await tx.examCategory.update({ where: { id }, data: input });
    await audit(actor.id, "category.update", "ExamCategory", id, input as Prisma.InputJsonValue, tx);
    return row;
  });
}

/** Archives when referenced, hard-deletes when empty. */
export async function removeCategory(actor: Actor, id: string) {
  const row = await prisma.examCategory.findUnique({ where: { id }, include: { _count: { select: { examinations: true } } } });
  if (!row) throw notFound("Category");
  return prisma.$transaction(async (tx) => {
    if (row._count.examinations > 0) {
      await tx.examCategory.update({ where: { id }, data: { status: "ARCHIVED" } });
      await audit(actor.id, "category.archive", "ExamCategory", id, undefined, tx);
      return { archived: true };
    }
    await tx.examCategory.delete({ where: { id } });
    await audit(actor.id, "category.delete", "ExamCategory", id, { name: row.name }, tx);
    return { archived: false };
  });
}

// ───────── Examinations ─────────
export async function listExaminations(p: Paging & { categoryId?: string }) {
  const where: Prisma.ExaminationWhereInput = {
    ...(p.categoryId && { categoryId: p.categoryId }),
    ...(p.q && { name: { contains: p.q, mode: "insensitive" } }),
  };
  const [items, total] = await Promise.all([
    prisma.examination.findMany({ where, orderBy: { name: "asc" }, skip: skip(p), take: p.pageSize, include: { category: { select: { name: true } }, _count: { select: { testSeries: true } } } }),
    prisma.examination.count({ where }),
  ]);
  return page(items, total, p);
}

export async function createExamination(actor: Actor, input: ExaminationCreate) {
  if (!(await prisma.examCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) throw badRequest("Category does not exist");
  const slug = await uniqueSlug("examination", input.slug ?? slugify(input.name));
  return prisma.$transaction(async (tx) => {
    const row = await tx.examination.create({ data: { ...input, slug } });
    await audit(actor.id, "examination.create", "Examination", row.id, { name: row.name }, tx);
    return row;
  });
}

export async function updateExamination(actor: Actor, id: string, input: Partial<ExaminationCreate>) {
  if (input.categoryId && !(await prisma.examCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } }))) throw badRequest("Category does not exist");
  if (input.slug) input.slug = await uniqueSlug("examination", input.slug, id);
  return prisma.$transaction(async (tx) => {
    const row = await tx.examination.update({ where: { id }, data: input });
    await audit(actor.id, "examination.update", "Examination", id, input as Prisma.InputJsonValue, tx);
    return row;
  });
}

export async function removeExamination(actor: Actor, id: string) {
  const row = await prisma.examination.findUnique({ where: { id }, include: { _count: { select: { testSeries: true } } } });
  if (!row) throw notFound("Examination");
  return prisma.$transaction(async (tx) => {
    if (row._count.testSeries > 0) {
      await tx.examination.update({ where: { id }, data: { status: "ARCHIVED" } });
      await audit(actor.id, "examination.archive", "Examination", id, undefined, tx);
      return { archived: true };
    }
    await tx.examination.delete({ where: { id } });
    await audit(actor.id, "examination.delete", "Examination", id, { name: row.name }, tx);
    return { archived: false };
  });
}

// ───────── Test series ─────────
export async function listSeriesAdmin(p: Paging & { examinationId?: string; status?: "DRAFT" | "PUBLISHED" | "ARCHIVED" }) {
  const where: Prisma.TestSeriesWhereInput = {
    ...(p.examinationId && { examinationId: p.examinationId }),
    ...(p.status && { status: p.status }),
    ...(p.q && { title: { contains: p.q, mode: "insensitive" } }),
  };
  const [items, total] = await Promise.all([
    prisma.testSeries.findMany({ where, orderBy: { createdAt: "desc" }, skip: skip(p), take: p.pageSize, include: { examination: { select: { name: true } }, _count: { select: { tests: true, entitlements: true } } } }),
    prisma.testSeries.count({ where }),
  ]);
  return page(items, total, p);
}

export async function getSeriesAdmin(id: string) {
  const row = await prisma.testSeries.findUnique({ where: { id }, include: { examination: { select: { name: true } }, tests: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true, status: true, durationMinutes: true, totalMarks: true, _count: { select: { questions: true } } } } } });
  if (!row) throw notFound("Test series");
  return row;
}

export async function createSeries(actor: Actor, input: SeriesCreate) {
  if (!(await prisma.examination.findUnique({ where: { id: input.examinationId }, select: { id: true } }))) throw badRequest("Examination does not exist");
  if (input.status === "PUBLISHED") throw badRequest("Add and publish at least one test before publishing the series");
  const slug = await uniqueSlug("testSeries", input.slug ?? slugify(input.title));
  return prisma.$transaction(async (tx) => {
    const row = await tx.testSeries.create({ data: { ...input, slug } });
    await audit(actor.id, "series.create", "TestSeries", row.id, { title: row.title }, tx);
    return row;
  });
}

export async function updateSeries(actor: Actor, id: string, input: Record<string, unknown> & { status?: "DRAFT" | "PUBLISHED" | "ARCHIVED"; isFree?: boolean; pricePaise?: number }) {
  const current = await prisma.testSeries.findUnique({ where: { id } });
  if (!current) throw notFound("Test series");
  const isFree = input.isFree ?? current.isFree;
  const pricePaise = input.pricePaise ?? current.pricePaise;
  if (isFree ? pricePaise !== 0 : pricePaise < 100) throw badRequest("Free series must cost 0; paid series must cost at least ₹1");
  // Changing the price of a series people already own is fine (entitlements are independent of price).
  const publishing = input.status === "PUBLISHED" && current.status !== "PUBLISHED";
  if (publishing) {
    const live = await prisma.test.count({ where: { seriesId: id, status: "PUBLISHED" } });
    if (live === 0) throw conflict("Publish at least one test before publishing the series");
  }
  return prisma.$transaction(async (tx) => {
    const row = await tx.testSeries.update({ where: { id }, data: { ...input, ...(publishing && { publishedAt: new Date() }) } as Prisma.TestSeriesUpdateInput });
    await audit(actor.id, publishing ? "series.publish" : input.status === "ARCHIVED" ? "series.archive" : "series.update", "TestSeries", id, input as Prisma.InputJsonValue, tx);
    return row;
  });
}

export async function removeSeries(actor: Actor, id: string) {
  const row = await prisma.testSeries.findUnique({ where: { id }, include: { _count: { select: { purchases: true, entitlements: true } }, tests: { select: { _count: { select: { attempts: true } } } } } });
  if (!row) throw notFound("Test series");
  const inUse = row._count.purchases + row._count.entitlements + row.tests.reduce((n, t) => n + t._count.attempts, 0) > 0;
  return prisma.$transaction(async (tx) => {
    if (inUse) {
      await tx.testSeries.update({ where: { id }, data: { status: "ARCHIVED" } });
      await audit(actor.id, "series.archive", "TestSeries", id, undefined, tx);
      return { archived: true };
    }
    await tx.testSeries.delete({ where: { id } });
    await audit(actor.id, "series.delete", "TestSeries", id, { title: row.title }, tx);
    return { archived: false };
  });
}
