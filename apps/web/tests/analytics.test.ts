import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { buildAnalytics, type ResultInput } from "../src/lib/analytics";
import type { Bucket } from "../src/lib/evaluation";

const b = (key: string, name: string, attempted: number, correct: number, timeSeconds = attempted * 30): Bucket =>
  ({ key, name, total: attempted, attempted, correct, incorrect: attempted - correct, score: correct * 2 - (attempted - correct) * 0.5, maxScore: attempted * 2, timeSeconds });

let day = 0;
const res = (over: Partial<ResultInput> & { topics?: Bucket[]; subjects?: Bucket[] } = {}): ResultInput => ({
  id: `r${++day}`, takenAt: new Date(Date.UTC(2026, 0, day)), testTitle: `Test ${day}`, score: 10, maxScore: 20, percentage: 50, accuracy: 60,
  attempted: 10, correct: 6, incorrect: 4, unattempted: 0, timeTakenSeconds: 300,
  breakdown: { subjects: over.subjects ?? [], topics: over.topics ?? [] }, ...over,
});

describe("analytics", () => {
  it("handles a student with no results", () => {
    const a = buildAnalytics([]);
    expect(a.summary.attempts).toBe(0);
    expect(a.summary.avgPercentage).toBe(null);
    expect(a.recommendations.map((r) => r.id)).toEqual(["start"]);
    expect(a.trend.length).toBe(0);
  });

  it("orders the trend chronologically regardless of input order and computes the delta", () => {
    const r1 = res({ percentage: 40 }), r2 = res({ percentage: 55 }), r3 = res({ percentage: 70 });
    const a = buildAnalytics([r3, r1, r2]);
    expect(a.trend.map((t) => t.percentage)).toEqual([40, 55, 70]);
    expect(a.summary.latestPercentage).toBe(70);
    expect(a.summary.deltaVsPrevious).toBe(15);
    expect(a.summary.bestPercentage).toBe(70);
    expect(a.summary.avgPercentage).toBe(55);
  });

  it("merges topics across attempts and flags weak ones only with enough data", () => {
    const a = buildAnalytics([
      res({ topics: [b("Maths/Algebra", "Algebra", 4, 1), b("Maths/Geometry", "Geometry", 10, 9), b("Eng/Tenses", "Tenses", 3, 0)] }),
      res({ topics: [b("Maths/Algebra", "Algebra", 4, 1)] }),
    ]);
    const algebra = a.topics.find((t) => t.key === "Maths/Algebra")!;
    expect(algebra.attempted).toBe(8);
    expect(algebra.accuracy).toBe(25);
    expect(a.weak.map((t) => t.name)).toEqual(["Algebra"]); // Tenses has only 3 questions: not judged
    expect(a.strong.map((t) => t.name)).toEqual(["Geometry"]);
    expect(a.recommendations.some((r) => r.id === "weak-Maths/Algebra" && /25%/.test(r.detail))).toBe(true);
  });

  it("never divides by zero for topics with nothing attempted", () => {
    const a = buildAnalytics([res({ topics: [{ key: "X/Y", name: "Y", total: 5, attempted: 0, correct: 0, incorrect: 0, score: 0, maxScore: 10, timeSeconds: 0 }] })]);
    expect(a.topics[0].accuracy).toBe(null);
    expect(a.topics[0].avgSeconds).toBe(null);
    expect(a.weak.length).toBe(0);
  });

  it("recommends speed work for slow, inaccurate topics", () => {
    const a = buildAnalytics([res({ attempted: 20, topics: [b("M/Slow", "Slow", 10, 5, 10 * 120), b("M/Fast", "Fast", 10, 9, 10 * 20)] })]);
    expect(a.recommendations.some((r) => r.id === "slow-M/Slow")).toBe(true);
    expect(a.recommendations.some((r) => r.id === "slow-M/Fast")).toBe(false);
  });

  it("warns about guessing under negative marking and about skipping too much", () => {
    const guessy = buildAnalytics([res({ attempted: 30, correct: 10, incorrect: 20, unattempted: 0 })]);
    expect(guessy.recommendations.some((r) => r.id === "guessing")).toBe(true);
    const skippy = buildAnalytics([res({ attempted: 10, correct: 9, incorrect: 1, unattempted: 20 })]);
    expect(skippy.recommendations.some((r) => r.id === "unattempted")).toBe(true);
    const fine = buildAnalytics([res({ attempted: 30, correct: 25, incorrect: 5, unattempted: 0 })]);
    expect(fine.recommendations.some((r) => r.id === "guessing" || r.id === "unattempted")).toBe(false);
  });

  it("detects improving and declining streaks over 3-vs-3 tests", () => {
    const up = buildAnalytics([30, 32, 31, 50, 52, 55].map((p) => res({ percentage: p })));
    expect(up.recommendations.some((r) => r.id === "improving")).toBe(true);
    const down = buildAnalytics([60, 62, 61, 40, 42, 41].map((p) => res({ percentage: p })));
    expect(down.recommendations.some((r) => r.id === "declining")).toBe(true);
  });

  it("asks for more data when there are fewer than 3 tests", () => {
    expect(buildAnalytics([res()]).recommendations.some((r) => r.id === "more-data")).toBe(true);
  });
});
