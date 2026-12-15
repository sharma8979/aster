import type { Bucket } from "@/lib/evaluation";

/** Pure analytics + recommendation engine over a student's evaluated results. No I/O, fully unit-tested. */

export type ResultInput = {
  id: string; takenAt: Date; testTitle: string;
  score: number; maxScore: number; percentage: number; accuracy: number;
  attempted: number; correct: number; incorrect: number; unattempted: number; timeTakenSeconds: number;
  breakdown: { sections?: Bucket[]; subjects?: Bucket[]; topics?: Bucket[] };
};

export type SkillRow = {
  key: string; name: string; parent?: string; questions: number; attempted: number; correct: number;
  accuracy: number | null; scorePct: number | null; avgSeconds: number | null;
};

export const MIN_SAMPLE = 5;      // questions needed before a topic is judged weak/strong
export const WEAK_BELOW = 60;     // accuracy %
export const STRONG_FROM = 80;

export type Summary = {
  attempts: number; avgPercentage: number | null; bestPercentage: number | null; latestPercentage: number | null; deltaVsPrevious: number | null;
  overallAccuracy: number | null; hoursPracticed: number; avgSecondsPerQuestion: number | null; recentVsEarlier: number | null;
};

export type Recommendation = { id: string; tone: "warning" | "info" | "success"; title: string; detail: string; topic?: string };

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

function aggregate(results: ResultInput[], pick: (r: ResultInput) => Bucket[] | undefined, withParent = false): SkillRow[] {
  const map = new Map<string, { name: string; parent?: string; total: number; attempted: number; correct: number; score: number; max: number; time: number }>();
  for (const r of results) {
    for (const b of pick(r) ?? []) {
      const cur = map.get(b.key) ?? { name: b.name, parent: withParent ? b.key.split("/")[0] : undefined, total: 0, attempted: 0, correct: 0, score: 0, max: 0, time: 0 };
      cur.total += b.total; cur.attempted += b.attempted; cur.correct += b.correct; cur.score += b.score; cur.max += b.maxScore; cur.time += b.timeSeconds;
      map.set(b.key, cur);
    }
  }
  return [...map].map(([key, v]) => ({
    key, name: v.name, parent: v.parent, questions: v.total, attempted: v.attempted, correct: v.correct,
    accuracy: pct(v.correct, v.attempted), scorePct: v.max > 0 ? Math.round((v.score / v.max) * 1000) / 10 : null,
    avgSeconds: v.attempted > 0 ? Math.round(v.time / v.attempted) : null,
  }));
}

export function buildAnalytics(input: ResultInput[]) {
  const results = [...input].sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime());
  const n = results.length;

  const trend = results.map((r, i) => ({ n: i + 1, id: r.id, date: r.takenAt.toISOString().slice(0, 10), test: r.testTitle, percentage: Math.round(r.percentage * 10) / 10, accuracy: Math.round(r.accuracy * 10) / 10 }));
  const sum = (f: (r: ResultInput) => number) => results.reduce((a, r) => a + f(r), 0);
  const totals = { attempted: sum((r) => r.attempted), correct: sum((r) => r.correct), incorrect: sum((r) => r.incorrect), unattempted: sum((r) => r.unattempted), seconds: sum((r) => r.timeTakenSeconds) };
  const questionsSeen = totals.attempted + totals.unattempted;

  const subjects = aggregate(results, (r) => r.breakdown.subjects).sort((a, b) => (a.accuracy ?? 101) - (b.accuracy ?? 101));
  const topics = aggregate(results, (r) => r.breakdown.topics, true);
  const judged = topics.filter((t) => t.attempted >= MIN_SAMPLE && t.accuracy != null);
  const weak = judged.filter((t) => t.accuracy! < WEAK_BELOW).sort((a, b) => a.accuracy! - b.accuracy! || b.attempted - a.attempted);
  const strong = judged.filter((t) => t.accuracy! >= STRONG_FROM).sort((a, b) => b.accuracy! - a.accuracy! || b.attempted - a.attempted);

  const last3 = trend.slice(-3).map((t) => t.percentage);
  const prev3 = trend.slice(-6, -3).map((t) => t.percentage);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const summary: Summary = {
    attempts: n,
    avgPercentage: n ? Math.round((sum((r) => r.percentage) / n) * 10) / 10 : null,
    bestPercentage: n ? Math.max(...results.map((r) => r.percentage)) : null,
    latestPercentage: n ? trend[n - 1].percentage : null,
    deltaVsPrevious: n >= 2 ? Math.round((trend[n - 1].percentage - trend[n - 2].percentage) * 10) / 10 : null,
    overallAccuracy: pct(totals.correct, totals.attempted),
    hoursPracticed: Math.round((totals.seconds / 3600) * 10) / 10,
    avgSecondsPerQuestion: totals.attempted ? Math.round(totals.seconds / totals.attempted) : null,
    recentVsEarlier: last3.length >= 3 && prev3.length >= 3 ? Math.round(((avg(last3) ?? 0) - (avg(prev3) ?? 0)) * 10) / 10 : null,
  };

  return { summary, trend, subjects, topics, weak, strong, recommendations: recommend({ n, totals, questionsSeen, summary, weak, strong, topics }) };
}

type RecInput = {
  n: number; questionsSeen: number; totals: { attempted: number; correct: number; incorrect: number; unattempted: number; seconds: number };
  summary: Summary; weak: SkillRow[]; strong: SkillRow[]; topics: SkillRow[];
};

function recommend({ n, totals, questionsSeen, summary, weak, strong, topics }: RecInput): Recommendation[] {
  const out: Recommendation[] = [];
  if (n === 0) return [{ id: "start", tone: "info", title: "Take your first test", detail: "Analytics unlock after your first completed test. Start with a free one to set a baseline." }];
  if (n < 3) out.push({ id: "more-data", tone: "info", title: "Take a few more tests", detail: `Insights get reliable after about 3 tests; you have completed ${n}.` });

  for (const t of weak.slice(0, 3)) {
    out.push({ id: `weak-${t.key}`, tone: "warning", topic: t.key, title: `Revise ${t.name}${t.parent && t.parent !== t.name ? ` (${t.parent})` : ""}`,
      detail: `You got ${t.accuracy}% right across ${t.attempted} questions. Re-learn the concepts, then do a focused practice set before the next full test.` });
  }

  // Slow and inaccurate: costing both time and marks.
  const avgSec = summary.avgSecondsPerQuestion;
  if (avgSec) {
    for (const t of topics.filter((x) => x.attempted >= MIN_SAMPLE && x.avgSeconds && x.avgSeconds > avgSec * 1.5 && (x.accuracy ?? 100) < 70).slice(0, 2)) {
      out.push({ id: `slow-${t.key}`, tone: "warning", topic: t.key, title: `Speed up ${t.name}`,
        detail: `${t.name} takes you about ${t.avgSeconds}s per question versus ${avgSec}s overall, and accuracy is ${t.accuracy}%. Practise short timed sets and learn shortcuts.` });
    }
  }

  const wrongRate = totals.attempted ? totals.incorrect / totals.attempted : 0;
  if (totals.attempted >= 20 && wrongRate > 0.35) {
    out.push({ id: "guessing", tone: "warning", title: "Guess less, skip more",
      detail: `${Math.round(wrongRate * 100)}% of the questions you attempt are wrong. With negative marking, skipping a doubtful question is usually better than guessing.` });
  }
  const skipRate = questionsSeen ? totals.unattempted / questionsSeen : 0;
  if (questionsSeen >= 20 && skipRate > 0.25) {
    out.push({ id: "unattempted", tone: "info", title: "You leave many questions unattempted",
      detail: `${Math.round(skipRate * 100)}% of questions were skipped. If accuracy on attempted questions is good, attempt more of the questions you can solve in under a minute.` });
  }
  if (summary.recentVsEarlier != null) {
    if (summary.recentVsEarlier >= 3) out.push({ id: "improving", tone: "success", title: "You are improving", detail: `Your last 3 tests average ${summary.recentVsEarlier} points higher than the 3 before. Keep the routine going.` });
    else if (summary.recentVsEarlier <= -3) out.push({ id: "declining", tone: "warning", title: "Scores have dipped recently", detail: `Your last 3 tests average ${Math.abs(summary.recentVsEarlier)} points lower than the 3 before. Review the mistakes in your latest results before taking another test.` });
  }
  if (strong.length) {
    const s = strong[0];
    out.push({ id: `strong-${s.key}`, tone: "success", topic: s.key, title: `${s.name} is a strength`, detail: `${s.accuracy}% accuracy across ${s.attempted} questions. A quick revision is enough - spend the saved time on weaker topics.` });
  }
  if (out.length === 0 || (out.length === 1 && out[0].id === "more-data")) {
    out.push({ id: "steady", tone: "success", title: "No weak areas detected yet", detail: "Nothing stands out below 60% accuracy. Keep taking full-length tests under timed conditions." });
  }
  return out;
}

export const formatDuration = (sec: number | null) => (sec == null ? "-" : sec >= 3600 ? `${Math.floor(sec / 3600)}h ${Math.round((sec % 3600) / 60)}m` : sec >= 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`);
