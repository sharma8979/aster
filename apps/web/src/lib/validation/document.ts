import { z } from "zod";
import { optionInput } from "@/lib/validation/question";

export const documentListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** One reviewed question coming back from the review screen. */
export const importItem = z.object({
  key: z.number().int().min(0),
  type: z.enum(["SINGLE_MCQ", "MULTI_MCQ", "TRUE_FALSE"]),
  statement: z.string().trim().min(3).max(10_000),
  options: z.array(optionInput.pick({ text: true, isCorrect: true })).min(2).max(6),
  explanation: z.string().trim().max(10_000).nullish(),
  subject: z.string().trim().max(80).nullish(),
  topic: z.string().trim().max(120).nullish(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
  marks: z.number().positive().max(100).default(1),
  negativeMarks: z.number().min(0).max(100).default(0),
});

export const importBody = z.object({
  items: z.array(importItem).max(500).default([]),
  rejectKeys: z.array(z.number().int().min(0)).max(2000).default([]),
  /** Imported questions can go straight to the bank or wait for a second look. */
  status: z.enum(["APPROVED", "PENDING_REVIEW"]).default("APPROVED"),
}).refine((b) => b.items.length > 0 || b.rejectKeys.length > 0, { message: "Nothing to import or reject" });

export type ImportBody = z.infer<typeof importBody>;
