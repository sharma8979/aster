import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { evaluate, rankStats, type EvalQuestion } from "@/lib/evaluation";
import { shuffle, shuffleWithinSections } from "@/lib/shuffle";
import { canAcceptSave, deadlineFor, effectiveSubmitTime, isExpired, remainingMs, SAVE_GRACE_MS } from "@/lib/exam-clock";
import { canStartTest } from "@/lib/access";
import { deriveStatus } from "@/lib/palette";

const q = (id: string, correct: string[], o: Partial<EvalQuestion> = {}): EvalQuestion => ({
  testQuestionId: id, sectionId: "s1", subject: "Maths", topic: "Algebra", marks: 2, negativeMarks: 0.5, correctOptionIds: correct, ...o,
});
const a = (id: string, ...sel: string[]) => ({ testQuestionId: id, selectedOptionIds: sel, timeSpentSeconds: 10 });

describe("evaluate", () => {
  it("awards marks, deducts negative, ignores unattempted", () => {
    const r = evaluate([q("1", ["a"]), q("2", ["b"]), q("3", ["c"])], [a("1", "a"), a("2", "x")], { s1: "Quant" }, 120);
    expect(r.score).toBe(1.5); // +2 −0.5 +0
    expect(r.maxScore).toBe(6);
    expect([r.attempted, r.correct, r.incorrect, r.unattempted]).toEqual([2, 1, 1, 1]);
    expect(r.accuracy).toBe(50);
    expect(r.percentage).toBe(25);
    expect(r.timeTakenSeconds).toBe(120);
    expect(r.perQuestion.map((p) => p.isCorrect)).toEqual([true, false, null]);
  });
  it("all-or-nothing for multi-answer questions", () => {
    const m = q("1", ["a", "b"]);
    expect(evaluate([m], [a("1", "a", "b")]).score).toBe(2);
    expect(evaluate([m], [a("1", "b", "a")]).score).toBe(2); // order-insensitive
    expect(evaluate([m], [a("1", "a")]).score).toBe(-0.5); // partial = wrong
    expect(evaluate([m], [a("1", "a", "b", "c")]).score).toBe(-0.5);
  });
  it("does not accumulate floating-point error", () => {
    const qs = Array.from({ length: 30 }, (_, i) => q(String(i), ["a"], { marks: 1, negativeMarks: 0.33 }));
    const r = evaluate(qs, qs.map((x) => a(x.testQuestionId, "z")));
    expect(r.score).toBe(-9.9); // exactly 30 × −0.33
  });
  it("handles an empty / untouched test", () => {
    const r = evaluate([q("1", ["a"])], []);
    expect([r.score, r.accuracy, r.percentage, r.unattempted]).toEqual([0, 0, 0, 1]);
    expect(evaluate([], []).percentage).toBe(0);
  });
  it("ignores duplicate selections that aren't a set", () => {
    expect(evaluate([q("1", ["a"])], [a("1", "a", "a")]).score).toBe(-0.5);
  });
  it("breaks results down by section, subject and topic", () => {
    const qs = [q("1", ["a"]), q("2", ["a"], { sectionId: "s2", subject: "English", topic: null }), q("3", ["a"], { subject: null })];
    const r = evaluate(qs, [a("1", "a"), a("2", "x")], { s1: "Quant", s2: "Verbal" });
    const sec = Object.fromEntries(r.breakdown.sections.map((b) => [b.name, b]));
    expect([sec["Quant"].total, sec["Quant"].correct, sec["Quant"].score]).toEqual([2, 1, 2]);
    expect([sec["Verbal"].incorrect, sec["Verbal"].score]).toEqual([1, -0.5]);
    expect(r.breakdown.subjects.map((b) => b.name).sort()).toEqual(["English", "General", "Maths"]);
    expect(r.breakdown.sections.reduce((n, b) => n + b.score, 0)).toBe(r.score);
    expect(r.breakdown.topics.find((b) => b.name === "Algebra")!.timeSeconds).toBe(10);
  });
});

describe("rankStats", () => {
  it("needs a minimum cohort", () => expect(rankStats(5, [1, 2, 3])).toBeNull());
  it("ranks and computes percentile", () => {
    const r = rankStats(7, [9, 8, 7, 3, 1])!;
    expect([r.rank, r.outOf, r.percentile]).toEqual([3, 6, 40]);
  });
});

describe("shuffle", () => {
  it("is a permutation and does not mutate the input", () => {
    const src = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(src);
    expect([...out].sort()).toEqual(src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it("is deterministic for a fixed rng", () => {
    let i = 0; const rng = () => [0.1, 0.9, 0.5, 0.3][i++ % 4];
    const x = shuffle([1, 2, 3, 4, 5], rng); i = 0;
    expect(shuffle([1, 2, 3, 4, 5], rng)).toEqual(x);
  });
  it("keeps sections in order but mixes inside them", () => {
    const items = [{ id: 1, sectionId: "a" }, { id: 2, sectionId: "a" }, { id: 3, sectionId: "b" }, { id: 4, sectionId: "b" }, { id: 5, sectionId: "a" }];
    const out = shuffleWithinSections(items, () => 0.4);
    expect(out.map((x) => x.sectionId)).toEqual(["a", "a", "a", "b", "b"]);
    expect(out.map((x) => x.id).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("exam clock", () => {
  const start = new Date("2026-01-01T10:00:00Z");
  const exp = deadlineFor(start, 30);
  it("computes the deadline and remaining time", () => {
    expect(exp.toISOString()).toBe("2026-01-01T10:30:00.000Z");
    expect(remainingMs(exp, new Date("2026-01-01T10:29:00Z"))).toBe(60_000);
    expect(remainingMs(exp, new Date("2026-01-01T11:00:00Z"))).toBe(0);
  });
  it("expires exactly at the deadline", () => {
    expect(isExpired(exp, new Date("2026-01-01T10:29:59.999Z"))).toBe(false);
    expect(isExpired(exp, exp)).toBe(true);
  });
  it("accepts saves within the grace window only", () => {
    expect(canAcceptSave(exp, new Date(exp.getTime() + SAVE_GRACE_MS))).toBe(true);
    expect(canAcceptSave(exp, new Date(exp.getTime() + SAVE_GRACE_MS + 1))).toBe(false);
  });
  it("scores late submissions as of the deadline", () => {
    expect(effectiveSubmitTime(exp, new Date("2026-01-01T12:00:00Z"))).toBe(exp);
    const early = new Date("2026-01-01T10:10:00Z");
    expect(effectiveSubmitTime(exp, early)).toBe(early);
  });
});

describe("access + palette", () => {
  const base = { seriesIsFree: false, testIsFreePreview: false, hasEntitlement: false, isStaff: false };
  it("locks paid content without an entitlement", () => expect(canStartTest(base)).toBe(false));
  it("opens for free series, previews, owners and staff", () => {
    expect(canStartTest({ ...base, seriesIsFree: true })).toBe(true);
    expect(canStartTest({ ...base, testIsFreePreview: true })).toBe(true);
    expect(canStartTest({ ...base, hasEntitlement: true })).toBe(true);
    expect(canStartTest({ ...base, isStaff: true })).toBe(true);
  });
  it("derives palette status", () => {
    expect(deriveStatus({ visited: false, answered: false, marked: false })).toBe("NOT_VISITED");
    expect(deriveStatus({ visited: true, answered: false, marked: false })).toBe("NOT_ANSWERED");
    expect(deriveStatus({ visited: true, answered: true, marked: false })).toBe("ANSWERED");
    expect(deriveStatus({ visited: true, answered: false, marked: true })).toBe("MARKED_FOR_REVIEW");
    expect(deriveStatus({ visited: true, answered: true, marked: true })).toBe("ANSWERED_MARKED");
  });
});
