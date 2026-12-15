"use client";

import { useState } from "react";
import { Check, X, Minus, Flag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { MathText } from "@/components/math-text";
import { QuestionImage } from "@/components/exam/question-image";
import { cn } from "@/lib/utils";

export type Solution = {
  number: number; section: string | null; statement: string; imageUrl: string | null; explanation: string | null;
  subject: string | null; topic: string | null; marks: number; negativeMarks: number;
  attempted: boolean; isCorrect: boolean | null; marksAwarded: number; timeSpentSeconds: number; markedForReview: boolean;
  options: { id: string; text: string; imageUrl: string | null; isCorrect: boolean; selected: boolean }[];
};

const FILTERS = [["all", "All"], ["correct", "Correct"], ["incorrect", "Incorrect"], ["unattempted", "Unattempted"]] as const;
const kind = (s: Solution) => (!s.attempted ? "unattempted" : s.isCorrect ? "correct" : "incorrect");

export function Solutions({ items }: { items: Solution[] }) {
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const shown = items.filter((s) => f === "all" || kind(s) === f);
  const count = (k: string) => items.filter((s) => k === "all" || kind(s) === k).length;
  return (
    <section>
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter solutions">
        {FILTERS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={f === k} onClick={() => setF(k)}
            className={cn("rounded-full px-3 py-1 text-sm", f === k ? "bg-brand text-white" : "bg-slate-100 text-muted hover:bg-slate-200")}>{label} ({count(k)})</button>
        ))}
      </div>
      <ol className="mt-4 space-y-4">
        {shown.map((s) => {
          const k = kind(s);
          return (
            <li key={s.number} className="rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[var(--shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">Q{s.number}</span>
                  {s.section && <Badge>{s.section}</Badge>}
                  {s.subject && <Badge tone="brand">{s.subject}{s.topic ? ` · ${s.topic}` : ""}</Badge>}
                  {s.markedForReview && <Badge tone="warning"><Flag className="mr-1 size-3" />Marked</Badge>}
                </div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="text-xs text-muted">{s.timeSpentSeconds}s</span>
                  {k === "correct" && <Badge tone="success"><Check className="mr-1 size-3" />Correct +{s.marksAwarded}</Badge>}
                  {k === "incorrect" && <Badge tone="danger"><X className="mr-1 size-3" />Incorrect {s.marksAwarded}</Badge>}
                  {k === "unattempted" && <Badge><Minus className="mr-1 size-3" />Unattempted 0</Badge>}
                </div>
              </div>
              <p className="mt-3 whitespace-pre-wrap"><MathText text={s.statement} /></p>
              {s.imageUrl && <QuestionImage src={s.imageUrl} alt="Question diagram" className="mt-3 max-h-64 rounded-lg border border-border" />}
              <ul className="mt-4 space-y-2">
                {s.options.map((o, i) => (
                  <li key={o.id} className={cn("flex items-start gap-3 rounded-lg border px-3 py-2 text-sm",
                    o.isCorrect ? "border-success bg-success/10" : o.selected ? "border-danger bg-danger/10" : "border-border")}>
                    <span className="font-medium text-muted">{String.fromCharCode(65 + i)}.</span>
                    <span className="flex-1 whitespace-pre-wrap"><MathText text={o.text} /></span>
                    {o.isCorrect && <span className="flex items-center gap-1 text-xs font-medium text-success"><Check className="size-3.5" />Correct answer</span>}
                    {o.selected && !o.isCorrect && <span className="text-xs font-medium text-danger">Your answer</span>}
                    {o.selected && o.isCorrect && <span className="text-xs font-medium text-success">Your answer</span>}
                  </li>
                ))}
              </ul>
              {s.explanation && (<div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm"><p className="font-medium">Explanation</p><p className="mt-1 whitespace-pre-wrap text-muted"><MathText text={s.explanation} /></p></div>)}
            </li>
          );
        })}
        {shown.length === 0 && <li className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted">Nothing in this category.</li>}
      </ol>
    </section>
  );
}
