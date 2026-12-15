import { z } from "zod";

export const optionInput = z.object({
  text: z.string().trim().min(1).max(2000),
  imageUrl: z.string().url().max(500).nullish(),
  isCorrect: z.boolean(),
});

const base = {
  type: z.enum(["SINGLE_MCQ", "MULTI_MCQ", "TRUE_FALSE"]).default("SINGLE_MCQ"),
  statement: z.string().trim().min(3).max(10_000),
  imageUrl: z.string().url().max(500).nullish(),
  explanation: z.string().trim().max(10_000).nullish(),
  subject: z.string().trim().max(80).nullish(),
  topic: z.string().trim().max(120).nullish(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
  marks: z.number().positive().max(100).default(1),
  negativeMarks: z.number().min(0).max(100).default(0),
  options: z.array(optionInput).min(2).max(6),
};

export const questionCreate = z.object({
  ...base,
  status: z.enum(["DRAFT", "PENDING_REVIEW", "APPROVED"]).default("APPROVED"),
  allowDuplicate: z.boolean().default(false),
});

export const questionUpdate = z.object({
  ...base,
  status: z.enum(["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"]),
}).partial();

export const questionListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.enum(["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"]).optional(),
  subject: z.string().trim().max(80).optional(),
  topic: z.string().trim().max(120).optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
});

export type QuestionCreate = z.infer<typeof questionCreate>;
export type OptionInput = z.infer<typeof optionInput>;
export type QuestionUpdate = z.infer<typeof questionUpdate>;
