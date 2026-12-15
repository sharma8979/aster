export type EvalQuestion = {
  testQuestionId: string; sectionId: string | null; subject: string | null; topic: string | null;
  marks: number; negativeMarks: number; correctOptionIds: string[];
};
export type EvalResponse = { testQuestionId: string; selectedOptionIds: string[]; timeSpentSeconds: number };
export type Bucket = { key: string; name: string; total: number; attempted: number; correct: number; incorrect: number; score: number; maxScore: number; timeSeconds: number };
export type EvalResult = {
  perQuestion: { testQuestionId: string; attempted: boolean; isCorrect: boolean | null; marksAwarded: number }[];
  score: number; maxScore: number; percentage: number; accuracy: number;
  attempted: number; correct: number; incorrect: number; unattempted: number; timeTakenSeconds: number;
  breakdown: { sections: Bucket[]; subjects: Bucket[]; topics: Bucket[] };
};

/** Work in hundredths so 0.33 × n never accumulates float error. */
const cents = (n: number) => Math.round(n * 100);
const fromCents = (n: number) => n / 100;

const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set(a).size === a.length && a.every((x) => new Set(b).has(x));

/**
 * Pure scoring. Rules:
 *  - unattempted (no option selected): 0
 *  - correct (selected set === correct set; no partial credit for multi-answer): +marks
 *  - incorrect: −negativeMarks
 * Everything is computed from DB data; nothing from the client's claimed score.
 */
export function evaluate(questions: EvalQuestion[], responses: EvalResponse[], sectionNames: Record<string, string> = {}, timeTakenSeconds = 0): EvalResult {
  const byQ = new Map(responses.map((r) => [r.testQuestionId, r]));
  const buckets = { sections: new Map<string, Bucket>(), subjects: new Map<string, Bucket>(), topics: new Map<string, Bucket>() };
  const bucket = (m: Map<string, Bucket>, key: string, name: string) => {
    if (!m.has(key)) m.set(key, { key, name, total: 0, attempted: 0, correct: 0, incorrect: 0, score: 0, maxScore: 0, timeSeconds: 0 });
    return m.get(key)!;
  };

  let score = 0, max = 0, attempted = 0, correct = 0;
  const perQuestion: EvalResult["perQuestion"] = [];

  for (const q of questions) {
    const r = byQ.get(q.testQuestionId);
    const picked = r?.selectedOptionIds ?? [];
    const did = picked.length > 0;
    const ok = did && sameSet(picked, q.correctOptionIds);
    const awarded = ok ? cents(q.marks) : did ? -cents(q.negativeMarks) : 0;
    score += awarded; max += cents(q.marks);
    if (did) attempted++;
    if (ok) correct++;
    perQuestion.push({ testQuestionId: q.testQuestionId, attempted: did, isCorrect: did ? ok : null, marksAwarded: fromCents(awarded) });

    const subject = q.subject?.trim() || "General";
    const targets = [
      bucket(buckets.sections, q.sectionId ?? "none", q.sectionId ? (sectionNames[q.sectionId] ?? "Section") : "General"),
      bucket(buckets.subjects, subject, subject),
      bucket(buckets.topics, `${subject}/${q.topic?.trim() || "General"}`, q.topic?.trim() || "General"),
    ];
    for (const b of targets) {
      b.total++; b.maxScore += cents(q.marks); b.score += awarded; b.timeSeconds += r?.timeSpentSeconds ?? 0;
      if (did) { b.attempted++; if (ok) b.correct++; else b.incorrect++; }
    }
  }

  const finish = (m: Map<string, Bucket>) => [...m.values()].map((b) => ({ ...b, score: fromCents(b.score), maxScore: fromCents(b.maxScore) }));
  return {
    perQuestion,
    score: fromCents(score), maxScore: fromCents(max),
    percentage: max > 0 ? Math.round((score / max) * 10_000) / 100 : 0,
    accuracy: attempted > 0 ? Math.round((correct / attempted) * 10_000) / 100 : 0,
    attempted, correct, incorrect: attempted - correct, unattempted: questions.length - attempted,
    timeTakenSeconds,
    breakdown: { sections: finish(buckets.sections), subjects: finish(buckets.subjects), topics: finish(buckets.topics) },
  };
}

/** Rank/percentile only make sense with enough comparison data. */
export const MIN_COHORT_FOR_RANK = 5;
export function rankStats(myScore: number, otherScores: number[]) {
  const total = otherScores.length + 1;
  if (total < MIN_COHORT_FOR_RANK) return null;
  const better = otherScores.filter((s) => s > myScore).length;
  const below = otherScores.filter((s) => s < myScore).length;
  return { rank: better + 1, outOf: total, percentile: Math.round((below / (total - 1)) * 10_000) / 100 };
}
