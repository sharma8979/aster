import "server-only";
import type { Prisma, QuestionType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { AppError, conflict, forbidden, notFound } from "@/lib/api/http";
import { canStartTest } from "@/lib/access";
import { evaluate, rankStats } from "@/lib/evaluation";
import { canAcceptSave, deadlineFor, effectiveSubmitTime, isExpired, remainingMs } from "@/lib/exam-clock";
import { deriveStatus, isMarked, type ResponseStatus } from "@/lib/palette";
import { shuffle, shuffleWithinSections } from "@/lib/shuffle";
import type { ResponseUpdate } from "@/lib/validation/attempt";
import { isStaff, type AppRole } from "@/lib/auth/rbac";
import { hasActivePass } from "@/server/services/passes";

type Actor = { id: string; role: AppRole };
/** Stored on TestAttempt.optionOrder: per question, its type and the option ids in the order shown. */
type AttemptMeta = Record<string, { type: QuestionType; options: string[] }>;

const publishedTest = { status: "PUBLISHED", series: { status: "PUBLISHED", examination: { status: "PUBLISHED", category: { status: "PUBLISHED" } } } } as const;

// ───────────────────────── start ─────────────────────────
export async function startAttempt(actor: Actor, testId: string) {
  const test = await prisma.test.findFirst({
    where: { id: testId, ...publishedTest },
    include: {
      series: { select: { id: true, isFree: true } },
      questions: { orderBy: { sortOrder: "asc" }, select: { id: true, sectionId: true, question: { select: { type: true, options: { orderBy: { sortOrder: "asc" }, select: { id: true } } } } } },
    },
  });
  if (!test) throw notFound("Test");
  if (test.questions.length === 0) throw conflict("This test has no questions yet");

  const now = new Date();
  const [entitlement, pass] = await Promise.all([
    prisma.entitlement.findFirst({
      where: { userId: actor.id, seriesId: test.series.id, status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: { id: true },
    }),
    hasActivePass(actor.id, now),
  ]);
  if (!canStartTest({ seriesIsFree: test.series.isFree, testIsFreePreview: test.isFreePreview, hasEntitlement: !!entitlement, hasPass: pass, isStaff: isStaff(actor.role) })) {
    throw forbidden("Purchase this test series to unlock this test");
  }

  // Questions (within sections) and options are shuffled once, then frozen on the attempt.
  const ordered = test.shuffleQuestions ? shuffleWithinSections(test.questions) : test.questions;
  const meta: AttemptMeta = {};
  for (const tq of test.questions) {
    const ids = tq.question.options.map((o) => o.id);
    meta[tq.id] = { type: tq.question.type, options: test.shuffleOptions && tq.question.type !== "TRUE_FALSE" ? shuffle(ids) : ids };
  }

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent "start" clicks for the same user+test.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${actor.id}:${testId}`}, 0))`; // returns void -> executeRaw
    const existing = await tx.testAttempt.findFirst({ where: { userId: actor.id, testId, status: "IN_PROGRESS" }, select: { id: true, expiresAt: true } });
    if (existing && !isExpired(existing.expiresAt, now)) return { attemptId: existing.id, resumed: true };
    // An abandoned, expired attempt is finalized (outside this tx) before a fresh one is created.
    if (existing) await finalizeAttempt(existing.id, now);

    const attempt = await tx.testAttempt.create({
      data: {
        userId: actor.id, testId, startedAt: now, expiresAt: deadlineFor(now, test.durationMinutes),
        questionOrder: ordered.map((q) => q.id), optionOrder: meta as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return { attemptId: attempt.id, resumed: false };
  });
}

// ───────────────────────── read for the exam UI ─────────────────────────
async function loadOwned(actor: Actor, attemptId: string) {
  const a = await prisma.testAttempt.findUnique({ where: { id: attemptId }, select: { id: true, userId: true, status: true, expiresAt: true } });
  if (!a || a.userId !== actor.id) throw notFound("Attempt"); // never reveal other users' attempts
  return a;
}

export async function getAttemptForExam(actor: Actor, attemptId: string) {
  let a = await loadOwned(actor, attemptId);
  const now = new Date();
  if (a.status === "IN_PROGRESS" && isExpired(a.expiresAt, now)) {
    await finalizeAttempt(attemptId, now);
    a = await loadOwned(actor, attemptId);
  }
  if (a.status !== "IN_PROGRESS") return { finished: true as const, attemptId };

  const full = await prisma.testAttempt.findUniqueOrThrow({
    where: { id: attemptId },
    include: {
      test: { select: { title: true, durationMinutes: true, defaultNegative: true, sections: { orderBy: { sortOrder: "asc" }, select: { id: true, name: true } } } },
      responses: { select: { testQuestionId: true, selectedOptionIds: true, status: true, timeSpentSeconds: true } },
    },
  });
  const order = full.questionOrder as string[];
  const meta = full.optionOrder as unknown as AttemptMeta;
  const tqs = await prisma.testQuestion.findMany({
    where: { id: { in: order } },
    select: { id: true, sectionId: true, marks: true, negativeMarks: true, question: { select: { type: true, statement: true, imageUrl: true, options: { select: { id: true, text: true, imageUrl: true } } } } },
  });
  const byId = new Map(tqs.map((t) => [t.id, t]));

  // NOTE: options are projected explicitly — isCorrect and explanation are never selected.
  const questions = order.map((id, i) => {
    const t = byId.get(id)!;
    const opts = new Map(t.question.options.map((o) => [o.id, o]));
    return {
      id, number: i + 1, sectionId: t.sectionId, type: t.question.type, statement: t.question.statement, imageUrl: t.question.imageUrl,
      marks: Number(t.marks), negativeMarks: Number(t.negativeMarks),
      options: meta[id].options.map((oid) => ({ id: oid, text: opts.get(oid)!.text, imageUrl: opts.get(oid)!.imageUrl })),
    };
  });

  return {
    finished: false as const,
    attemptId, testTitle: full.test.title, serverNow: now.toISOString(), remainingMs: remainingMs(full.expiresAt, now),
    sections: full.test.sections, questions,
    responses: Object.fromEntries(full.responses.map((r) => [r.testQuestionId, { selected: r.selectedOptionIds, status: r.status as ResponseStatus, timeSpentSeconds: r.timeSpentSeconds }])),
  };
}

// ───────────────────────── autosave ─────────────────────────
export async function saveResponses(actor: Actor, attemptId: string, updates: ResponseUpdate[]) {
  const a = await loadOwned(actor, attemptId);
  const now = new Date();
  if (a.status !== "IN_PROGRESS") throw new AppError(409, "This attempt has already been submitted", "submitted", { attemptId });
  if (!canAcceptSave(a.expiresAt, now)) {
    await finalizeAttempt(attemptId, now);
    throw new AppError(409, "Time is up — your attempt was submitted automatically", "expired", { attemptId });
  }

  const row = await prisma.testAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { optionOrder: true } });
  const meta = row.optionOrder as unknown as AttemptMeta;
  for (const u of updates) {
    const m = meta[u.testQuestionId];
    if (!m) throw new AppError(400, "Unknown question for this attempt", "bad_request");
    const sel = u.selectedOptionIds;
    if (sel) {
      if (new Set(sel).size !== sel.length) throw new AppError(400, "Duplicate option selected", "bad_request");
      if (!sel.every((id) => m.options.includes(id))) throw new AppError(400, "Option does not belong to this question", "bad_request");
      if (m.type !== "MULTI_MCQ" && sel.length > 1) throw new AppError(400, "Only one option may be selected", "bad_request");
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM test_attempts WHERE id = ${attemptId} FOR UPDATE`; // serialize with submit
    const cur = await tx.testAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { status: true } });
    if (cur.status !== "IN_PROGRESS") throw new AppError(409, "This attempt has already been submitted", "submitted", { attemptId });

    const existing = await tx.attemptResponse.findMany({ where: { attemptId, testQuestionId: { in: updates.map((u) => u.testQuestionId) } } });
    const prev = new Map(existing.map((r) => [r.testQuestionId, r]));
    for (const u of updates) {
      const p = prev.get(u.testQuestionId);
      const selected = u.selectedOptionIds ?? p?.selectedOptionIds ?? [];
      const marked = u.marked ?? (p ? isMarked(p.status as ResponseStatus) : false);
      const status = deriveStatus({ visited: true, answered: selected.length > 0, marked });
      const timeSpentSeconds = Math.max(p?.timeSpentSeconds ?? 0, u.timeSpentSeconds ?? 0); // never goes backwards
      await tx.attemptResponse.upsert({
        where: { attemptId_testQuestionId: { attemptId, testQuestionId: u.testQuestionId } },
        create: { attemptId, testQuestionId: u.testQuestionId, selectedOptionIds: selected, status, timeSpentSeconds },
        update: { selectedOptionIds: selected, status, timeSpentSeconds },
      });
    }
    await tx.testAttempt.update({ where: { id: attemptId }, data: { lastSavedAt: now } });
  });
  return { savedAt: now.toISOString(), serverNow: now.toISOString(), remainingMs: remainingMs(a.expiresAt, now) };
}

// ───────────────────────── submit / evaluate ─────────────────────────
export async function submitAttempt(actor: Actor, attemptId: string) {
  await loadOwned(actor, attemptId);
  const status = await finalizeAttempt(attemptId, new Date());
  return { attemptId, status, resultUrl: `/attempt/${attemptId}/result` };
}

/**
 * Idempotent. Locks the attempt row, so concurrent submits / autosaves / sweepers can't
 * double-score or lose a save; the loser simply observes the winner's result.
 */
export async function finalizeAttempt(attemptId: string, now: Date) {
  const attempt = await prisma.testAttempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true, status: true, startedAt: true, expiresAt: true,
      test: { select: { sections: { select: { id: true, name: true } }, questions: { select: { id: true, sectionId: true, marks: true, negativeMarks: true, question: { select: { subject: true, topic: true, options: { select: { id: true, isCorrect: true } } } } } } } },
    },
  });
  if (!attempt) throw notFound("Attempt");
  if (attempt.status !== "IN_PROGRESS") return attempt.status;

  const submittedAt = effectiveSubmitTime(attempt.expiresAt, now);
  const finalStatus = isExpired(attempt.expiresAt, now) ? "AUTO_SUBMITTED" : "SUBMITTED";
  const questions = attempt.test.questions.map((t) => ({
    testQuestionId: t.id, sectionId: t.sectionId, subject: t.question.subject, topic: t.question.topic,
    marks: Number(t.marks), negativeMarks: Number(t.negativeMarks), correctOptionIds: t.question.options.filter((o) => o.isCorrect).map((o) => o.id),
  }));
  const sectionNames = Object.fromEntries(attempt.test.sections.map((s) => [s.id, s.name]));

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM test_attempts WHERE id = ${attemptId} FOR UPDATE`;
    const cur = await tx.testAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { status: true } });
    if (cur.status !== "IN_PROGRESS") return cur.status; // another request already finalized it

    const responses = await tx.attemptResponse.findMany({ where: { attemptId } });
    const takenSeconds = Math.max(0, Math.round((submittedAt.getTime() - attempt.startedAt.getTime()) / 1000));
    const result = evaluate(questions, responses.map((r) => ({ testQuestionId: r.testQuestionId, selectedOptionIds: r.selectedOptionIds, timeSpentSeconds: r.timeSpentSeconds })), sectionNames, takenSeconds);

    const perQ = new Map(result.perQuestion.map((p) => [p.testQuestionId, p]));
    for (const r of responses) {
      const p = perQ.get(r.testQuestionId)!;
      await tx.attemptResponse.update({ where: { id: r.id }, data: { isCorrect: p.isCorrect, marksAwarded: p.marksAwarded } });
    }
    await tx.testAttempt.update({ where: { id: attemptId }, data: { status: finalStatus, submittedAt, version: { increment: 1 } } });
    await tx.testResult.create({
      data: {
        attemptId, score: result.score, maxScore: result.maxScore, percentage: result.percentage, accuracy: result.accuracy,
        attempted: result.attempted, correct: result.correct, incorrect: result.incorrect, unattempted: result.unattempted,
        timeTakenSeconds: result.timeTakenSeconds, breakdown: result.breakdown as unknown as Prisma.InputJsonValue,
      },
    });
    return finalStatus;
  });
}

/** Auto-submits attempts whose time ran out but nobody touched. Called by the scheduler. */
export async function sweepExpiredAttempts(limit = 200) {
  const now = new Date();
  const stale = await prisma.testAttempt.findMany({ where: { status: "IN_PROGRESS", expiresAt: { lt: now } }, select: { id: true }, orderBy: { expiresAt: "asc" }, take: limit });
  let done = 0;
  for (const { id } of stale) {
    try { await finalizeAttempt(id, now); done++; } catch (e) { console.error("[sweep] failed", id, e); }
  }
  return { found: stale.length, finalized: done };
}

// ───────────────────────── results ─────────────────────────
export async function getResultView(actor: Actor, attemptId: string) {
  const a = await prisma.testAttempt.findUnique({
    where: { id: attemptId },
    include: { result: true, test: { select: { id: true, title: true, series: { select: { slug: true, title: true } }, sections: { select: { id: true, name: true } } } }, responses: true },
  });
  if (!a || a.userId !== actor.id) throw notFound("Attempt");
  if (a.status === "IN_PROGRESS") throw new AppError(409, "Submit the test to see results", "in_progress"); // no answers before submission
  if (!a.result) throw notFound("Result");

  const order = a.questionOrder as string[];
  const meta = a.optionOrder as unknown as AttemptMeta;
  const tqs = await prisma.testQuestion.findMany({
    where: { id: { in: order } },
    select: { id: true, sectionId: true, marks: true, negativeMarks: true, question: { select: { statement: true, imageUrl: true, explanation: true, subject: true, topic: true, options: { select: { id: true, text: true, imageUrl: true, isCorrect: true } } } } },
  });
  const byId = new Map(tqs.map((t) => [t.id, t]));
  const resp = new Map(a.responses.map((r) => [r.testQuestionId, r]));
  const sectionName = new Map(a.test.sections.map((s) => [s.id, s.name]));

  const solutions = order.map((id, i) => {
    const t = byId.get(id)!; const r = resp.get(id);
    const opts = new Map(t.question.options.map((o) => [o.id, o]));
    return {
      number: i + 1, section: t.sectionId ? (sectionName.get(t.sectionId) ?? null) : null,
      statement: t.question.statement, imageUrl: t.question.imageUrl, explanation: t.question.explanation,
      subject: t.question.subject, topic: t.question.topic, marks: Number(t.marks), negativeMarks: Number(t.negativeMarks),
      attempted: (r?.selectedOptionIds.length ?? 0) > 0, isCorrect: r?.isCorrect ?? null, marksAwarded: r?.marksAwarded ? Number(r.marksAwarded) : 0,
      timeSpentSeconds: r?.timeSpentSeconds ?? 0, markedForReview: r ? isMarked(r.status as ResponseStatus) : false,
      options: meta[id].options.map((oid) => ({ id: oid, text: opts.get(oid)!.text, imageUrl: opts.get(oid)!.imageUrl, isCorrect: opts.get(oid)!.isCorrect, selected: r?.selectedOptionIds.includes(oid) ?? false })),
    };
  });

  // Rank among other students' best scores on the same test (only shown with a big enough cohort).
  const others = await prisma.$queryRaw<{ best: string }[]>`
    SELECT MAX(r.score)::text AS best FROM test_results r JOIN test_attempts t ON t.id = r."attemptId"
    WHERE t."testId" = ${a.test.id} AND t."userId" <> ${actor.id} AND t.status <> 'IN_PROGRESS' GROUP BY t."userId"`;
  const rank = rankStats(Number(a.result.score), others.map((o) => Number(o.best)));

  return {
    attemptId, status: a.status, testId: a.test.id, testTitle: a.test.title, seriesSlug: a.test.series.slug, seriesTitle: a.test.series.title,
    submittedAt: a.submittedAt, result: { ...a.result, score: Number(a.result.score), maxScore: Number(a.result.maxScore) }, rank, solutions,
  };
}

export async function listAttempts(actor: Actor, take = 20) {
  const rows = await prisma.testAttempt.findMany({
    where: { userId: actor.id }, orderBy: { startedAt: "desc" }, take,
    select: { id: true, status: true, startedAt: true, expiresAt: true, test: { select: { title: true } }, result: { select: { score: true, maxScore: true, percentage: true } } },
  });
  return rows.map((r) => ({ id: r.id, status: r.status, startedAt: r.startedAt, expiresAt: r.expiresAt, expired: r.expiresAt.getTime() <= Date.now(), testTitle: r.test.title, result: r.result ? { score: Number(r.result.score), maxScore: Number(r.result.maxScore), percentage: r.result.percentage } : null }));
}

/** Instructions page data: public test facts + whether the caller can start / resume. */
export async function getTestIntro(actor: Actor, testId: string) {
  const t = await prisma.test.findFirst({
    where: { id: testId, ...publishedTest },
    select: { id: true, title: true, instructions: true, durationMinutes: true, totalMarks: true, defaultMarks: true, defaultNegative: true, shuffleQuestions: true, isFreePreview: true,
      series: { select: { id: true, slug: true, title: true, isFree: true } }, sections: { orderBy: { sortOrder: "asc" }, select: { name: true, _count: { select: { questions: true } } } }, _count: { select: { questions: true } } },
  });
  if (!t) throw notFound("Test");
  const now = new Date();
  const [ent, active, pass] = await Promise.all([
    prisma.entitlement.findFirst({ where: { userId: actor.id, seriesId: t.series.id, status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } }),
    prisma.testAttempt.findFirst({ where: { userId: actor.id, testId, status: "IN_PROGRESS", expiresAt: { gt: now } }, select: { id: true } }),
    hasActivePass(actor.id, now),
  ]);
  const allowed = canStartTest({ seriesIsFree: t.series.isFree, testIsFreePreview: t.isFreePreview, hasEntitlement: !!ent, hasPass: pass, isStaff: isStaff(actor.role) });
  return {
    id: t.id, title: t.title, instructions: t.instructions, durationMinutes: t.durationMinutes, totalMarks: Number(t.totalMarks), marksPerCorrect: Number(t.defaultMarks), negativePerWrong: Number(t.defaultNegative),
    questionCount: t._count.questions, sections: t.sections.map((s) => ({ name: s.name, questions: s._count.questions })), series: t.series, allowed, resumeAttemptId: active?.id ?? null,
  };
}
