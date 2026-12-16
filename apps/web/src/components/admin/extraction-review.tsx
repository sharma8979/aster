"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Select, Textarea } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ApiError, api, describeError } from "@/lib/api/client";
import { needsAttention, type Candidate } from "@/lib/extraction";
import { cn } from "@/lib/utils";

type Q = Candidate & { key: number };
export type PlacedQuestion = { id: string; statement: string; subject: string | null; topic: string | null; marks: number; negativeMarks: number; options: { label: string; text: string; isCorrect: boolean }[] };
type Draft = {
  type: Candidate["type"]; statement: string; options: { text: string; isCorrect: boolean }[];
  explanation: string; subject: string; topic: string; difficulty: Candidate["difficulty"]; marks: string; negativeMarks: string;
};

const toDraft = (q: Q): Draft => ({
  type: q.type, statement: q.statement, options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })), explanation: q.explanation ?? "",
  subject: q.subject ?? "", topic: q.topic ?? "", difficulty: q.difficulty, marks: String(q.marks ?? 1), negativeMarks: String(q.negativeMarks ?? 0),
});

/** Mirrors the server rules so problems show immediately; the server re-validates everything. */
function localProblems(d: Draft): string[] {
  const out: string[] = [];
  const texts = d.options.map((o) => o.text.replace(/\s+/g, " ").trim());
  const correct = d.options.filter((o) => o.isCorrect).length;
  if (d.statement.trim().length < 3) out.push("Question text is too short");
  if (d.options.length < 2) out.push("Needs at least two options");
  if (texts.some((t) => !t)) out.push("An option is empty");
  if (new Set(texts).size !== texts.length) out.push("Options must be distinct");
  if (d.type === "SINGLE_MCQ" && correct !== 1) out.push("Pick exactly one correct option");
  if (d.type === "TRUE_FALSE" && d.options.length !== 2) out.push("True/False needs exactly 2 options");
  if (d.type === "MULTI_MCQ" && (correct < 1 || correct === d.options.length)) out.push("Pick at least one (but not every) correct option");
  if (!(Number(d.marks) > 0)) out.push("Marks must be positive");
  if (!(Number(d.negativeMarks) >= 0)) out.push("Negative marks cannot be below 0");
  return out;
}

/**
 * Review extracted questions. `forTest` is the in-builder mode: imported questions are approved at once and handed
 * back through `onImported` so the test builder can add them to the test.
 */
export function ExtractionReview({ documentId, questions, forTest, onImported }: { documentId: string; questions: Q[]; forTest?: boolean; onImported?: (placed: PlacedQuestion[], remaining: number) => void | Promise<void> }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() => Object.fromEntries(questions.map((q) => [q.key, toDraft(q)])));
  // Clean extractions are pre-selected; anything flagged must be consciously ticked after a look.
  const [selected, setSelected] = useState<Set<number>>(() => new Set(questions.filter((q) => !needsAttention(q)).map((q) => q.key)));
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [status, setStatus] = useState<"APPROVED" | "PENDING_REVIEW">(forTest ? "APPROVED" : "PENDING_REVIEW");
  const [busy, setBusy] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string[]>>({});

  const shown = useMemo(() => (onlyFlagged ? questions.filter(needsAttention) : questions), [questions, onlyFlagged]);
  const flagged = questions.filter(needsAttention).length;
  const set = (key: number, patch: Partial<Draft>) => setDrafts((p) => ({ ...p, [key]: { ...p[key], ...patch } }));
  const toggle = (key: number) => setSelected((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  async function submit(mode: "import" | "reject") {
    const keys = [...selected].filter((k) => questions.some((q) => q.key === k));
    if (!keys.length) return toast.info("Select at least one question");
    if (mode === "import") {
      const bad = keys.filter((k) => localProblems(drafts[k]).length);
      if (bad.length) { setServerErrors({}); return toast.error(`${bad.length} selected question(s) still have problems - fix or untick them`); }
    }
    setBusy(true);
    setServerErrors({});
    try {
      const body = mode === "reject" ? { rejectKeys: keys } : {
        status,
        items: keys.map((k) => {
          const d = drafts[k];
          return { key: k, type: d.type, statement: d.statement.trim(), options: d.options.map((o) => ({ text: o.text.trim(), isCorrect: o.isCorrect })), explanation: d.explanation.trim() || null, subject: d.subject.trim() || null, topic: d.topic.trim() || null, difficulty: d.difficulty, marks: Number(d.marks), negativeMarks: Number(d.negativeMarks) };
        }),
      };
      const r = await api<{ imported: number; skippedDuplicates: unknown[]; placed: PlacedQuestion[]; remaining: number }>("POST", `/api/admin/documents/${documentId}/import`, body);
      if (forTest && mode === "import") {
        toast.success(`Added ${r.placed.length} question${r.placed.length === 1 ? "" : "s"} to the test${r.skippedDuplicates.length ? ` (${r.skippedDuplicates.length} already in the bank were reused)` : ""}`);
        setSelected(new Set());
        await onImported?.(r.placed, r.remaining);
        return;
      }
      toast.success(mode === "reject" ? `Rejected ${keys.length}` : `Imported ${r.imported}${r.skippedDuplicates.length ? ` · ${r.skippedDuplicates.length} duplicate(s) skipped` : ""}`);
      setSelected(new Set());
      if (forTest) await onImported?.([], r.remaining); else router.refresh();
    } catch (e) {
      if (e instanceof ApiError && e.details && typeof e.details === "object" && !Array.isArray(e.details)) setServerErrors(e.details as Record<string, string[]>);
      toast.error(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Extracted questions">
      <div className="sticky top-0 z-10 -mx-2 mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/95 p-3 shadow-sm backdrop-blur">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={shown.length > 0 && shown.every((q) => selected.has(q.key))} onChange={(e) => setSelected((s) => { const n = new Set(s); for (const q of shown) { if (e.target.checked) n.add(q.key); else n.delete(q.key); } return n; })} aria-label="Select all shown" />
          {selected.size} selected
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <Checkbox checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} />Only flagged ({flagged})
        </label>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!forTest && (
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-9 w-48" aria-label="Status for imported questions">
              <option value="PENDING_REVIEW">Import as pending review</option>
              <option value="APPROVED">Import as approved</option>
            </Select>
          )}
          <Button size="sm" onClick={() => submit("import")} disabled={busy || selected.size === 0}>{busy ? "Working…" : forTest ? `Add ${selected.size} to test` : `Import ${selected.size}`}</Button>
          <Button size="sm" variant="danger" onClick={() => submit("reject")} disabled={busy || selected.size === 0}>Reject</Button>
        </div>
      </div>

      <div className="space-y-4">
        {shown.map((q) => {
          const d = drafts[q.key];
          const problems = [...localProblems(d), ...(serverErrors[q.key] ?? [])];
          const multi = d.type === "MULTI_MCQ";
          return (
            <Card key={q.key} className={cn("p-4", selected.has(q.key) && "ring-2 ring-brand/30")}>
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox checked={selected.has(q.key)} onChange={() => toggle(q.key)} aria-label={`Select question ${q.number ?? q.key + 1}`} />
                <span className="text-sm font-semibold">Q{q.number ?? q.key + 1}</span>
                {q.page != null && <span className="text-xs text-muted">page {q.page}</span>}
                <Badge tone={q.confidence >= 0.8 ? "success" : q.confidence >= 0.5 ? "warning" : "danger"}>{Math.round(q.confidence * 100)}% confidence</Badge>
                <Select value={d.type} onChange={(e) => set(q.key, { type: e.target.value as Draft["type"], options: d.options.map((o) => ({ ...o, isCorrect: false })) })} className="ml-auto h-8 w-36 text-xs" aria-label="Question type">
                  <option value="SINGLE_MCQ">Single answer</option><option value="MULTI_MCQ">Multiple answers</option><option value="TRUE_FALSE">True / False</option>
                </Select>
              </div>
              {q.issues.length > 0 && (
                <p className="mt-2 flex items-start gap-1.5 rounded-md bg-warning/10 px-2.5 py-1.5 text-xs text-amber-800"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{q.issues.join(" · ")}</p>
              )}
              <Textarea value={d.statement} onChange={(e) => set(q.key, { statement: e.target.value })} className="mt-3" aria-label="Question text" />
              <ul className="mt-3 space-y-2">
                {d.options.map((o, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <input
                      type={multi ? "checkbox" : "radio"} name={`correct-${q.key}`} checked={o.isCorrect} aria-label={`Option ${String.fromCharCode(65 + i)} is correct`}
                      onChange={() => set(q.key, { options: d.options.map((x, j) => ({ ...x, isCorrect: multi ? (j === i ? !x.isCorrect : x.isCorrect) : j === i })) })}
                      className="size-4 accent-[var(--brand)]"
                    />
                    <span className="w-5 text-sm font-medium text-muted">{String.fromCharCode(65 + i)}</span>
                    <Input value={o.text} onChange={(e) => set(q.key, { options: d.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} aria-label={`Option ${String.fromCharCode(65 + i)} text`} />
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove option" disabled={d.options.length <= 2} onClick={() => set(q.key, { options: d.options.filter((_, j) => j !== i) })}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
              {d.options.length < 6 && d.type !== "TRUE_FALSE" && (
                <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => set(q.key, { options: [...d.options, { text: "", isCorrect: false }] })}><Plus />Add option</Button>
              )}
              <div className="mt-3 grid gap-2 sm:grid-cols-5">
                <Input placeholder="Subject" value={d.subject} onChange={(e) => set(q.key, { subject: e.target.value })} aria-label="Subject" />
                <Input placeholder="Topic" value={d.topic} onChange={(e) => set(q.key, { topic: e.target.value })} aria-label="Topic" />
                <Select value={d.difficulty} onChange={(e) => set(q.key, { difficulty: e.target.value as Draft["difficulty"] })} aria-label="Difficulty"><option>EASY</option><option>MEDIUM</option><option>HARD</option></Select>
                <Input type="number" step="0.25" min="0" placeholder="Marks" value={d.marks} onChange={(e) => set(q.key, { marks: e.target.value })} aria-label="Marks" />
                <Input type="number" step="0.25" min="0" placeholder="Negative" value={d.negativeMarks} onChange={(e) => set(q.key, { negativeMarks: e.target.value })} aria-label="Negative marks" />
              </div>
              <Textarea value={d.explanation} onChange={(e) => set(q.key, { explanation: e.target.value })} placeholder="Explanation (optional)" className="mt-2 min-h-16" aria-label="Explanation" />
              {problems.length > 0 && <p className="mt-2 text-xs text-danger" role="alert">{problems.join(" · ")}</p>}
            </Card>
          );
        })}
        {shown.length === 0 && <Card className="p-6 text-center text-muted">Nothing flagged - everything extracted cleanly.</Card>}
      </div>
    </section>
  );
}
