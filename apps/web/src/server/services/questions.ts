import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { badRequest, conflict, notFound, page } from "@/lib/api/http";
import { contentHash, optionLabel, questionShapeErrors } from "@/lib/question-rules";
import type { QuestionCreate, QuestionUpdate } from "@/lib/validation/question";

type Actor = { id: string };

const withOptions = { options: { orderBy: { sortOrder: "asc" } } } satisfies Prisma.QuestionInclude;

function assertShape(type: QuestionCreate["type"], options: QuestionCreate["options"]) {
  const errs = questionShapeErrors({ type, options });
  if (errs.length) throw badRequest("Invalid question", errs);
}

export async function listQuestions(p: {
  page: number; pageSize: number; q?: string; status?: Prisma.QuestionWhereInput["status"]; subject?: string; topic?: string; difficulty?: "EASY" | "MEDIUM" | "HARD";
}) {
  const where: Prisma.QuestionWhereInput = {
    ...(p.status && { status: p.status }),
    ...(p.subject && { subject: p.subject }),
    ...(p.topic && { topic: p.topic }),
    ...(p.difficulty && { difficulty: p.difficulty }),
    ...(p.q && { statement: { contains: p.q, mode: "insensitive" } }),
  };
  const [items, total] = await Promise.all([
    prisma.question.findMany({ where, orderBy: { createdAt: "desc" }, skip: (p.page - 1) * p.pageSize, take: p.pageSize, include: withOptions }),
    prisma.question.count({ where }),
  ]);
  return page(items, total, p);
}

export async function getQuestion(id: string) {
  const q = await prisma.question.findUnique({ where: { id }, include: { ...withOptions, _count: { select: { testQuestions: true } } } });
  if (!q) throw notFound("Question");
  return q;
}

export async function createQuestion(actor: Actor, input: QuestionCreate) {
  assertShape(input.type, input.options);
  const hash = contentHash(input.statement, input.options);
  if (!input.allowDuplicate) {
    const dup = await prisma.question.findFirst({ where: { contentHash: hash, status: { not: "ARCHIVED" } }, select: { id: true } });
    if (dup) throw conflict("A question with identical content already exists", { duplicateOf: dup.id });
  }
  const { options, allowDuplicate: _ignored, ...rest } = input;
  void _ignored;
  return prisma.$transaction(async (tx) => {
    const q = await tx.question.create({
      data: {
        ...rest, contentHash: hash, createdById: actor.id,
        options: { create: options.map((o, i) => ({ label: optionLabel(i), text: o.text, imageUrl: o.imageUrl ?? null, isCorrect: o.isCorrect, sortOrder: i })) },
      },
      include: withOptions,
    });
    await audit(actor.id, "question.create", "Question", q.id, { status: q.status }, tx);
    return q;
  });
}

/** Content that affects scoring is frozen once any attempt exists on a test using the question. */
async function isScoringLocked(questionId: string) {
  return (await prisma.attemptResponse.count({ where: { testQuestion: { questionId } } })) > 0;
}

export async function updateQuestion(actor: Actor, id: string, input: QuestionUpdate) {
  const current = await prisma.question.findUnique({ where: { id }, include: withOptions });
  if (!current) throw notFound("Question");

  const { options, status, ...fields } = input;
  const scoringChange = options !== undefined || fields.type !== undefined || fields.marks !== undefined || fields.negativeMarks !== undefined;
  if (scoringChange && (await isScoringLocked(id))) {
    throw conflict("This question has been answered in live attempts; options, type and marks can no longer change. Archive it and create a corrected question instead.");
  }

  const type = fields.type ?? current.type;
  const nextOptions = options ?? current.options.map((o) => ({ text: o.text, imageUrl: o.imageUrl, isCorrect: o.isCorrect }));
  if (options !== undefined || fields.type !== undefined) assertShape(type, nextOptions);
  if (status === "APPROVED") assertShape(type, nextOptions); // never approve a malformed question

  const statement = fields.statement ?? current.statement;
  const hash = contentHash(statement, nextOptions);

  return prisma.$transaction(async (tx) => {
    if (options) {
      await tx.questionOption.deleteMany({ where: { questionId: id } });
      await tx.questionOption.createMany({ data: options.map((o, i) => ({ questionId: id, label: optionLabel(i), text: o.text, imageUrl: o.imageUrl ?? null, isCorrect: o.isCorrect, sortOrder: i })) });
    }
    const q = await tx.question.update({ where: { id }, data: { ...fields, ...(status && { status }), contentHash: hash }, include: withOptions });
    await audit(actor.id, status && status !== current.status ? `question.${status.toLowerCase()}` : "question.update", "Question", id, { from: current.status, to: q.status }, tx);
    return q;
  });
}

export async function removeQuestion(actor: Actor, id: string) {
  const q = await prisma.question.findUnique({ where: { id }, include: { _count: { select: { testQuestions: true } } } });
  if (!q) throw notFound("Question");
  return prisma.$transaction(async (tx) => {
    if (q._count.testQuestions > 0) {
      await tx.question.update({ where: { id }, data: { status: "ARCHIVED" } });
      await audit(actor.id, "question.archive", "Question", id, undefined, tx);
      return { archived: true };
    }
    await tx.question.delete({ where: { id } });
    await audit(actor.id, "question.delete", "Question", id, undefined, tx);
    return { archived: false };
  });
}

