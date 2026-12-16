import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { contentHash, questionShapeErrors } from "@/lib/question-rules";
import { userChangeError } from "@/lib/auth/user-rules";
import { slugify } from "@/lib/slug";
import { seriesCreate } from "@/lib/validation/catalogue";
import { testStructure } from "@/lib/validation/test";

const opts = (...c: boolean[]) => c.map((isCorrect, i) => ({ text: `opt ${i}`, isCorrect }));

describe("questionShapeErrors", () => {
  it("accepts a valid single-answer question", () => {
    expect(questionShapeErrors({ type: "SINGLE_MCQ", options: opts(true, false, false, false) })).toEqual([]);
  });
  it("rejects zero or multiple correct answers for single MCQ", () => {
    expect(questionShapeErrors({ type: "SINGLE_MCQ", options: opts(false, false) })).not.toEqual([]);
    expect(questionShapeErrors({ type: "SINGLE_MCQ", options: opts(true, true) })).not.toEqual([]);
  });
  it("multi MCQ needs 1+ correct but not all", () => {
    expect(questionShapeErrors({ type: "MULTI_MCQ", options: opts(true, true, false) })).toEqual([]);
    expect(questionShapeErrors({ type: "MULTI_MCQ", options: opts(true, true) })).not.toEqual([]);
  });
  it("true/false needs exactly two options", () => {
    expect(questionShapeErrors({ type: "TRUE_FALSE", options: opts(true, false, false) })).not.toEqual([]);
  });
  it("rejects duplicate option text (extra spaces ignored)", () => {
    expect(questionShapeErrors({ type: "SINGLE_MCQ", options: [{ text: "A  b", isCorrect: true }, { text: " A b ", isCorrect: false }] })).toContain("Options must be distinct");
  });
  it("allows options that differ only in case (e.g. ls -l vs ls -L)", () => {
    expect(questionShapeErrors({ type: "SINGLE_MCQ", options: [{ text: "ls -l", isCorrect: true }, { text: "ls -L", isCorrect: false }] })).not.toContain("Options must be distinct");
  });
});

describe("contentHash", () => {
  it("ignores whitespace, case and option order", () => {
    const a = contentHash("What is  2+2?", [{ text: "4" }, { text: "5" }]);
    const b = contentHash("what is 2+2? ", [{ text: "5" }, { text: "4" }]);
    expect(a).toBe(b);
  });
  it("differs when content differs", () => {
    expect(contentHash("q", [{ text: "1" }])).not.toBe(contentHash("q", [{ text: "2" }]));
  });
});

describe("userChangeError", () => {
  const sa = { id: "sa", role: "SUPER_ADMIN" as const };
  const ad = { id: "ad", role: "ADMIN" as const };
  const st = { id: "st", role: "STUDENT" as const };
  it("blocks self-modification", () => expect(userChangeError(sa, sa, { role: "STUDENT" })).not.toBeNull());
  it("super admin can change others", () => expect(userChangeError(sa, ad, { role: "STUDENT" })).toBeNull());
  it("admin can suspend students only", () => {
    expect(userChangeError(ad, st, { status: "SUSPENDED" })).toBeNull();
    expect(userChangeError(ad, sa, { status: "SUSPENDED" })).not.toBeNull();
    expect(userChangeError(ad, st, { role: "ADMIN" })).not.toBeNull();
  });
  it("students can change nobody else", () => {
    expect(userChangeError(st, ad, { status: "SUSPENDED" })).not.toBeNull();
  });
});

describe("slugify", () => {
  it("normalizes", () => {
    expect(slugify("SSC CGL – Tier I & II!")).toBe("ssc-cgl-tier-i-and-ii");
    expect(slugify("  Café  ")).toBe("cafe");
  });
});

describe("validation", () => {
  it("free series must cost 0, paid at least 100 paise", () => {
    const base = { examinationId: "e", title: "Title here" };
    expect(seriesCreate.safeParse({ ...base, isFree: true, pricePaise: 100 }).success).toBe(false);
    expect(seriesCreate.safeParse({ ...base, isFree: false, pricePaise: 0 }).success).toBe(false);
    expect(seriesCreate.safeParse({ ...base, isFree: false, pricePaise: 49900 }).success).toBe(true);
  });
  it("test structure requires sections and questions", () => {
    expect(testStructure.safeParse({ sections: [], questions: [] }).success).toBe(false);
  });
});

