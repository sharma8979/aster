import { z } from "zod";

export const responseUpdate = z.object({
  testQuestionId: z.string().min(1),
  /** Absent = leave unchanged. Empty array = clear the response. */
  selectedOptionIds: z.array(z.string().min(1)).max(6).optional(),
  marked: z.boolean().optional(),
  visited: z.boolean().optional(),
  /** Cumulative seconds on this question (absolute, so retries are idempotent). */
  timeSpentSeconds: z.number().int().min(0).max(36_000).optional(),
});

export const saveBody = z.object({ updates: z.array(responseUpdate).min(1).max(50) });
export type ResponseUpdate = z.infer<typeof responseUpdate>;
