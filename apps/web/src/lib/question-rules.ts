import { createHash } from "node:crypto";
import type { OptionInput } from "@/lib/validation/question";

type ShapeInput = { type: "SINGLE_MCQ" | "MULTI_MCQ" | "TRUE_FALSE"; options: Pick<OptionInput, "text" | "isCorrect">[] };

/** Returns a list of human-readable problems; empty = valid. Pure. */
export function questionShapeErrors({ type, options }: ShapeInput): string[] {
  const errors: string[] = [];
  const correct = options.filter((o) => o.isCorrect).length;
  const texts = options.map((o) => o.text.replace(/\s+/g, " ").trim());
  if (new Set(texts).size !== texts.length) errors.push("Options must be distinct");
  if (type === "TRUE_FALSE" && options.length !== 2) errors.push("True/False questions need exactly 2 options");
  if (type === "SINGLE_MCQ" && correct !== 1) errors.push("Single-answer questions need exactly one correct option");
  if (type === "MULTI_MCQ" && correct < 1) errors.push("Mark at least one correct option");
  if (type === "MULTI_MCQ" && correct === options.length) errors.push("Not every option can be correct");
  return errors;
}

/** Stable fingerprint of a question's content, order-insensitive for options. */
export function contentHash(statement: string, options: Pick<OptionInput, "text">[]): string {
  const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
  const payload = JSON.stringify([norm(statement), options.map((o) => norm(o.text)).sort()]);
  return createHash("sha256").update(payload).digest("hex");
}

export const optionLabel = (i: number) => String.fromCharCode(65 + i);
