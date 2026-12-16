import { z } from "zod";

/** Pure helpers + schemas shared by the upload API, the worker and the review UI. */

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export type DocKind = "PDF" | "CSV" | "XLSX" | "DOCX" | "TXT";

export const MIME: Record<DocKind, string> = {
  PDF: "application/pdf",
  CSV: "text/csv",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  TXT: "text/plain",
};

/** Decide the type from the file's bytes, never from the client-sent MIME type. */
export function detectKind(bytes: Uint8Array, fileName: string): DocKind | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const head = String.fromCharCode(...bytes.subarray(0, 5));
  if (head === "%PDF-") return ext === "pdf" ? "PDF" : null;
  if (head.startsWith("PK\x03\x04")) return ext === "xlsx" ? "XLSX" : ext === "docx" ? "DOCX" : null;
  if (ext === "csv" || ext === "txt" || ext === "md" || ext === "text") {
    // reject binary content masquerading as text
    const sample = bytes.subarray(0, 4096);
    for (const b of sample) if (b === 0) return null;
    return ext === "csv" ? "CSV" : "TXT";
  }
  return null;
}

/** Keep only a safe display name (the storage key never uses the client's file name). */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "file";
}

// ── extractor output ────────────────────────────────────────────────────────

export const candidateOption = z.object({ label: z.string(), text: z.string(), isCorrect: z.boolean() });
export const candidate = z.object({
  number: z.string().nullable().optional(),
  type: z.enum(["SINGLE_MCQ", "MULTI_MCQ", "TRUE_FALSE"]),
  statement: z.string(),
  options: z.array(candidateOption),
  explanation: z.string().nullable().optional(),
  subject: z.string().nullable().optional(),
  topic: z.string().nullable().optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
  marks: z.number().nullable().optional(),
  negativeMarks: z.number().nullable().optional(),
  page: z.number().int().nullable().optional(),
  confidence: z.number().min(0).max(1),
  issues: z.array(z.string()),
});
export type Candidate = z.infer<typeof candidate>;

export const extractorResponse = z.object({
  strategy: z.string(),
  totalPages: z.number().int().nullable().optional(),
  warnings: z.array(z.string()).default([]),
  questions: z.array(candidate),
});
export type ExtractorResponse = z.infer<typeof extractorResponse>;

/** What we persist in DocumentProcessingJob.resultJson. `key` is the stable index used by the review screen. */
export type StoredResult = {
  strategy: string;
  warnings: string[];
  questions: (Candidate & { key: number })[];
  imported: Record<string, string>; // key -> Question.id
  rejected: number[];
};

export function toStoredResult(r: ExtractorResponse): StoredResult {
  return { strategy: r.strategy, warnings: r.warnings, questions: r.questions.map((q, key) => ({ ...q, key })), imported: {}, rejected: [] };
}

/** Candidates the reviewer should look at first: low confidence or with issues. */
export const needsAttention = (c: Pick<Candidate, "confidence" | "issues">) => c.issues.length > 0 || c.confidence < 0.8;

export function summarise(result: StoredResult) {
  const total = result.questions.length;
  const imported = Object.keys(result.imported).length;
  const rejected = result.rejected.length;
  return { total, imported, rejected, pending: total - imported - rejected, flagged: result.questions.filter(needsAttention).length };
}

export type LogLine = { ts: string; level: "info" | "warn" | "error"; msg: string };
