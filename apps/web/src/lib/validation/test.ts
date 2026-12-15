import { z } from "zod";

export const testCreate = z.object({
  seriesId: z.string().min(1),
  title: z.string().trim().min(3).max(140),
  instructions: z.string().trim().max(10_000).nullish(),
  durationMinutes: z.number().int().min(1).max(600),
  defaultMarks: z.number().positive().max(100).default(1),
  defaultNegative: z.number().min(0).max(100).default(0),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  isFreePreview: z.boolean().default(false),
  sortOrder: z.number().int().min(0).default(0),
});
export const testUpdate = testCreate.omit({ seriesId: true }).partial();

/** Full replacement of a test's structure. Order of `questions` is the exam order. */
export const testStructure = z.object({
  sections: z.array(z.object({ name: z.string().trim().min(1).max(80), durationMinutes: z.number().int().min(1).max(600).nullish() })).min(1).max(10),
  questions: z
    .array(z.object({
      questionId: z.string().min(1),
      sectionIndex: z.number().int().min(0),
      marks: z.number().positive().max(100).optional(),
      negativeMarks: z.number().min(0).max(100).optional(),
    }))
    .min(1)
    .max(500),
});
export type TestStructure = z.infer<typeof testStructure>;
