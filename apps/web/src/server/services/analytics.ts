import "server-only";
import { prisma } from "@/lib/db/prisma";
import { buildAnalytics, type ResultInput } from "@/lib/analytics";
import type { Bucket } from "@/lib/evaluation";

/** A student's own analytics. Scoped strictly to userId; only evaluated results count. */
export async function getStudentAnalytics(userId: string) {
  const rows = await prisma.testResult.findMany({
    where: { attempt: { userId } }, orderBy: { createdAt: "desc" }, take: 60,
    select: { id: true, createdAt: true, score: true, maxScore: true, percentage: true, accuracy: true, attempted: true, correct: true, incorrect: true, unattempted: true, timeTakenSeconds: true, breakdown: true, attempt: { select: { test: { select: { title: true } } } } },
  });
  const input: ResultInput[] = rows.map((r) => ({
    id: r.id, takenAt: r.createdAt, testTitle: r.attempt.test.title, score: Number(r.score), maxScore: Number(r.maxScore), percentage: r.percentage, accuracy: r.accuracy,
    attempted: r.attempted, correct: r.correct, incorrect: r.incorrect, unattempted: r.unattempted, timeTakenSeconds: r.timeTakenSeconds,
    breakdown: (r.breakdown ?? {}) as { subjects?: Bucket[]; topics?: Bucket[]; sections?: Bucket[] },
  }));
  return buildAnalytics(input);
}

const DAYS = 30;
type DayRow = { day: Date; n: bigint | number };

function fillDays(rows: DayRow[]) {
  const map = new Map(rows.map((r) => [r.day.toISOString().slice(0, 10), Number(r.n)]));
  const out: { date: string; value: number }[] = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    out.push({ date: key, value: map.get(key) ?? 0 });
  }
  return out;
}

/** Platform analytics for admins: last-30-day activity plus content quality signals. */
export async function getAdminAnalytics() {
  const since = new Date(Date.now() - DAYS * 86_400_000);
  const [attempts, signups, revenue, topTests, hardest] = await Promise.all([
    prisma.$queryRaw<DayRow[]>`SELECT date_trunc('day', "startedAt") AS day, count(*) AS n FROM test_attempts WHERE "startedAt" >= ${since} GROUP BY 1`,
    prisma.$queryRaw<DayRow[]>`SELECT date_trunc('day', "createdAt") AS day, count(*) AS n FROM users WHERE role = 'STUDENT' AND "createdAt" >= ${since} GROUP BY 1`,
    prisma.$queryRaw<DayRow[]>`SELECT date_trunc('day', "updatedAt") AS day, sum("amountPaise") AS n FROM payments WHERE status IN ('CAPTURED','PARTIALLY_REFUNDED') AND "updatedAt" >= ${since} GROUP BY 1`,
    prisma.$queryRaw<{ title: string; attempts: bigint; avg: number | null }[]>`
      SELECT t.title, count(r.id) AS attempts, avg(r.percentage) AS avg
      FROM tests t JOIN test_attempts a ON a."testId" = t.id LEFT JOIN test_results r ON r."attemptId" = a.id
      GROUP BY t.id, t.title ORDER BY count(a.id) DESC LIMIT 8`,
    prisma.$queryRaw<{ id: string; statement: string; answered: bigint; rate: number }[]>`
      SELECT q.id, q.statement, count(*) AS answered, avg((ar."isCorrect")::int)::float AS rate
      FROM attempt_responses ar JOIN test_questions tq ON tq.id = ar."testQuestionId" JOIN questions q ON q.id = tq."questionId"
      WHERE ar."isCorrect" IS NOT NULL AND cardinality(ar."selectedOptionIds") > 0
      GROUP BY q.id, q.statement HAVING count(*) >= 5 ORDER BY rate ASC, count(*) DESC LIMIT 8`,
  ]);
  return {
    days: DAYS,
    attemptsPerDay: fillDays(attempts), signupsPerDay: fillDays(signups),
    revenuePerDay: fillDays(revenue).map((d) => ({ ...d, value: d.value / 100 })), // rupees for display
    topTests: topTests.map((t) => ({ title: t.title, attempts: Number(t.attempts), avgPercentage: t.avg == null ? null : Math.round(t.avg * 10) / 10 })),
    hardestQuestions: hardest.map((q) => ({ id: q.id, statement: q.statement.slice(0, 140), answered: Number(q.answered), correctPct: Math.round(q.rate * 1000) / 10 })),
  };
}
