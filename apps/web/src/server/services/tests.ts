import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { badRequest, conflict, notFound, page } from "@/lib/api/http";
import type { TestStructure } from "@/lib/validation/test";

type Actor = { id: string };

async function hasAttempts(testId: string) {
  return (await prisma.testAttempt.count({ where: { testId } })) > 0;
}

export async function listTests(p: { page: number; pageSize: number; seriesId?: string; q?: string }) {
  const where: Prisma.TestWhereInput = { ...(p.seriesId && { seriesId: p.seriesId }), ...(p.q && { title: { contains: p.q, mode: "insensitive" } }) };
  const [items, total] = await Promise.all([
    prisma.test.findMany({ where, orderBy: [{ seriesId: "asc" }, { sortOrder: "asc" }], skip: (p.page - 1) * p.pageSize, take: p.pageSize, include: { _count: { select: { questions: true, attempts: true } } } }),
    prisma.test.count({ where }),
  ]);
  return page(items, total, p);
}

/** Admin view: includes correct answers (never exposed to students). */
export async function getTestAdmin(id: string) {
  const t = await prisma.test.findUnique({
    where: { id },
    include: {
      sections: { orderBy: { sortOrder: "asc" } },
      questions: { orderBy: { sortOrder: "asc" }, include: { question: { include: { options: { orderBy: { sortOrder: "asc" } } } } } },
      _count: { select: { attempts: true } },
    },
  });
  if (!t) throw notFound("Test");
  return t;
}

export async function createTest(actor: Actor, input: { seriesId: string } & Record<string, unknown>) {
  if (!(await prisma.testSeries.findUnique({ where: { id: input.seriesId }, select: { id: true } }))) throw badRequest("Test series does not exist");
  return prisma.$transaction(async (tx) => {
    // New tests go to the end of the series (they used to all get sortOrder 0, i.e. an arbitrary order).
    const last = await tx.test.aggregate({ where: { seriesId: input.seriesId }, _max: { sortOrder: true } });
    const sortOrder = (input.sortOrder as number | undefined) || (last._max.sortOrder ?? 0) + 1;
    const t = await tx.test.create({ data: { ...input, sortOrder, totalMarks: 0 } as Prisma.TestUncheckedCreateInput });
    await audit(actor.id, "test.create", "Test", t.id, { title: t.title }, tx);
    return t;
  });
}

export async function updateTest(actor: Actor, id: string, input: Record<string, unknown>) {
  const t = await prisma.test.findUnique({ where: { id } });
  if (!t) throw notFound("Test");
  if (("durationMinutes" in input || "defaultNegative" in input || "defaultMarks" in input) && (await hasAttempts(id))) {
    throw conflict("Timing and marking cannot change after students have attempted this test");
  }
  return prisma.$transaction(async (tx) => {
    const row = await tx.test.update({ where: { id }, data: input as Prisma.TestUpdateInput });
    await audit(actor.id, "test.update", "Test", id, input as Prisma.InputJsonValue, tx);
    return row;
  });
}

/** Replaces sections + questions atomically and recomputes totalMarks. */
export async function setTestStructure(actor: Actor, id: string, s: TestStructure) {
  const test = await prisma.test.findUnique({ where: { id } });
  if (!test) throw notFound("Test");
  if (await hasAttempts(id)) throw conflict("This test already has attempts; its questions can no longer be changed");
  if (test.status === "PUBLISHED") throw conflict("Unpublish the test before changing its questions");

  const ids = s.questions.map((q) => q.questionId);
  if (new Set(ids).size !== ids.length) throw badRequest("A question can appear only once in a test");
  if (s.questions.some((q) => q.sectionIndex >= s.sections.length)) throw badRequest("sectionIndex refers to a section that does not exist");

  const found = await prisma.question.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, marks: true, negativeMarks: true } });
  const byId = new Map(found.map((q) => [q.id, q]));
  const missing = ids.filter((i) => !byId.has(i));
  if (missing.length) throw badRequest("Some questions do not exist", { missing });
  const notApproved = ids.filter((i) => byId.get(i)!.status !== "APPROVED");
  if (notApproved.length) throw badRequest("Only approved questions can be added to a test", { notApproved });

  return prisma.$transaction(async (tx) => {
    await tx.testQuestion.deleteMany({ where: { testId: id } });
    await tx.testSection.deleteMany({ where: { testId: id } });
    const sections = await Promise.all(s.sections.map((sec, i) => tx.testSection.create({ data: { testId: id, name: sec.name, durationMinutes: sec.durationMinutes ?? null, sortOrder: i } })));
    let total = 0;
    const rows = s.questions.map((q, i) => {
      const src = byId.get(q.questionId)!;
      const marks = q.marks ?? Number(test.defaultMarks ?? src.marks);
      const negativeMarks = q.negativeMarks ?? Number(test.defaultNegative);
      total += marks;
      return { testId: id, questionId: q.questionId, sectionId: sections[q.sectionIndex].id, sortOrder: i + 1, marks, negativeMarks };
    });
    await tx.testQuestion.createMany({ data: rows });
    const updated = await tx.test.update({ where: { id }, data: { totalMarks: total } });
    await audit(actor.id, "test.structure", "Test", id, { questions: rows.length, sections: sections.length, totalMarks: total }, tx);
    return updated;
  });
}

export async function publishTest(actor: Actor, id: string) {
  const t = await prisma.test.findUnique({ where: { id }, include: { questions: { select: { question: { select: { status: true } }, marks: true, negativeMarks: true } } } });
  if (!t) throw notFound("Test");
  const problems: string[] = [];
  if (t.questions.length === 0) problems.push("The test has no questions");
  if (t.questions.some((q) => q.question.status !== "APPROVED")) problems.push("Every question must be approved");
  if (t.durationMinutes < 1) problems.push("Duration must be at least 1 minute");
  if (t.questions.some((q) => Number(q.negativeMarks) > Number(q.marks))) problems.push("Negative marks cannot exceed marks");
  if (problems.length) throw conflict("Test is not ready to publish", problems);
  return prisma.$transaction(async (tx) => {
    const row = await tx.test.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    await audit(actor.id, "test.publish", "Test", id, undefined, tx);
    return row;
  });
}

export async function unpublishTest(actor: Actor, id: string) {
  const t = await prisma.test.findUnique({ where: { id }, select: { seriesId: true, status: true } });
  if (!t) throw notFound("Test");
  return prisma.$transaction(async (tx) => {
    const row = await tx.test.update({ where: { id }, data: { status: "DRAFT" } });
    // A published series must keep at least one live test.
    const live = await tx.test.count({ where: { seriesId: t.seriesId, status: "PUBLISHED" } });
    if (live === 0) await tx.testSeries.updateMany({ where: { id: t.seriesId, status: "PUBLISHED" }, data: { status: "DRAFT" } });
    await audit(actor.id, "test.unpublish", "Test", id, undefined, tx);
    return row;
  });
}

export async function removeTest(actor: Actor, id: string) {
  if (!(await prisma.test.findUnique({ where: { id }, select: { id: true } }))) throw notFound("Test");
  if (await hasAttempts(id)) {
    return prisma.$transaction(async (tx) => {
      await tx.test.update({ where: { id }, data: { status: "ARCHIVED" } });
      await audit(actor.id, "test.archive", "Test", id, undefined, tx);
      return { archived: true };
    });
  }
  return prisma.$transaction(async (tx) => {
    await tx.test.delete({ where: { id } });
    await audit(actor.id, "test.delete", "Test", id, undefined, tx);
    return { archived: false };
  });
}
