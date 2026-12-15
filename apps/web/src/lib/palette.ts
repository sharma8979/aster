export type ResponseStatus = "NOT_VISITED" | "NOT_ANSWERED" | "ANSWERED" | "MARKED_FOR_REVIEW" | "ANSWERED_MARKED";

/** Palette status from what the student has done. Pure so client and server agree. */
export function deriveStatus(s: { visited: boolean; answered: boolean; marked: boolean }): ResponseStatus {
  if (s.marked) return s.answered ? "ANSWERED_MARKED" : "MARKED_FOR_REVIEW";
  if (s.answered) return "ANSWERED";
  return s.visited ? "NOT_ANSWERED" : "NOT_VISITED";
}
export const isMarked = (st: ResponseStatus) => st === "MARKED_FOR_REVIEW" || st === "ANSWERED_MARKED";
export const isVisited = (st: ResponseStatus) => st !== "NOT_VISITED";
