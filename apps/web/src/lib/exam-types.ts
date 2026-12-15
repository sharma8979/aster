import type { ResponseStatus } from "@/lib/palette";

/** What the browser receives during an exam. Deliberately has NO correctness or explanation fields. */
export type ExamOption = { id: string; text: string; imageUrl: string | null };
export type ExamQuestion = {
  id: string; // TestQuestion id
  number: number;
  sectionId: string | null;
  type: "SINGLE_MCQ" | "MULTI_MCQ" | "TRUE_FALSE";
  statement: string;
  imageUrl: string | null;
  marks: number;
  negativeMarks: number;
  options: ExamOption[];
};
export type ExamPayload = {
  attemptId: string;
  testTitle: string;
  serverNow: string;
  remainingMs: number;
  sections: { id: string; name: string }[];
  questions: ExamQuestion[];
  responses: Record<string, { selected: string[]; status: ResponseStatus; timeSpentSeconds: number }>;
};

export type SaveUpdate = {
  testQuestionId: string;
  selectedOptionIds?: string[];
  marked?: boolean;
  visited?: boolean;
  timeSpentSeconds?: number;
};
