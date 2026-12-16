import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { detectKind, needsAttention, safeFileName, summarise, toStoredResult, extractorResponse } from "../src/lib/extraction";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("upload type detection", () => {
  it("trusts content, not the extension", () => {
    expect(detectKind(bytes("%PDF-1.7 ..."), "a.pdf")).toBe("PDF");
    expect(detectKind(bytes("%PDF-1.7 ..."), "a.csv")).toBe(null);
    expect(detectKind(bytes("PK\x03\x04zzz"), "a.xlsx")).toBe("XLSX");
    expect(detectKind(bytes("PK\x03\x04zzz"), "a.docx")).toBe("DOCX");
    expect(detectKind(bytes("PK\x03\x04zzz"), "a.zip")).toBe(null);
  });
  it("accepts text csv and rejects binary csv or unknown types", () => {
    expect(detectKind(bytes("question,a,b\n1,2,3"), "q.csv")).toBe("CSV");
    expect(detectKind(new Uint8Array([77, 90, 0, 1]), "q.csv")).toBe(null);
    expect(detectKind(bytes("1. Q?\n(A) x"), "notes.txt")).toBe("TXT");
    expect(detectKind(bytes("1. Q?\n(A) x"), "notes.md")).toBe("TXT");
    expect(detectKind(new Uint8Array([97, 0, 98, 0]), "notes.txt")).toBe(null);
    expect(detectKind(bytes("MZ"), "run.exe")).toBe(null);
  });
});

describe("file names", () => {
  it("strips paths and odd characters", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("C:\\x\\paper <1>.pdf")).toBe("paper _1_.pdf");
    expect(safeFileName("")).toBe("file");
    expect(safeFileName("a".repeat(300) + ".pdf").length <= 120).toBe(true);
  });
});

describe("extractor contract + review summary", () => {
  const raw = {
    strategy: "csv-template", warnings: [],
    questions: [
      { number: "1", type: "SINGLE_MCQ", statement: "Q one", options: [{ label: "A", text: "x", isCorrect: true }, { label: "B", text: "y", isCorrect: false }], difficulty: "EASY", confidence: 1, issues: [] },
      { number: "2", type: "SINGLE_MCQ", statement: "Q two", options: [{ label: "A", text: "x", isCorrect: false }, { label: "B", text: "y", isCorrect: false }], difficulty: "MEDIUM", confidence: 0.65, issues: ["Correct answer not found"] },
    ],
  };
  it("validates the extractor response and rejects malformed output", () => {
    expect(extractorResponse.safeParse(raw).success).toBe(true);
    expect(extractorResponse.safeParse({ ...raw, questions: [{ ...raw.questions[0], confidence: 7 }] }).success).toBe(false);
    expect(extractorResponse.safeParse({ strategy: "x" }).success).toBe(false);
  });
  it("assigns stable keys and counts flagged / pending", () => {
    const stored = toStoredResult(extractorResponse.parse(raw));
    expect(stored.questions.map((q) => q.key)).toEqual([0, 1]);
    expect(summarise(stored)).toEqual({ total: 2, imported: 0, rejected: 0, pending: 2, flagged: 1 });
    const done = { ...stored, imported: { "0": "qid" }, rejected: [1] };
    expect(summarise(done).pending).toBe(0);
  });
  it("flags low confidence or any issue", () => {
    expect(needsAttention({ confidence: 0.79, issues: [] })).toBe(true);
    expect(needsAttention({ confidence: 1, issues: ["x"] })).toBe(true);
    expect(needsAttention({ confidence: 0.9, issues: [] })).toBe(false);
  });
});
