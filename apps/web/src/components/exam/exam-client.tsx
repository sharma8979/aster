"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, CloudOff, Flag, Loader2, Eraser, PanelRightOpen, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ApiError, api, describeError } from "@/lib/api/client";
import type { ExamPayload, SaveUpdate } from "@/lib/exam-types";
import { monoNow } from "@/lib/mono-clock";
import { deriveStatus, isMarked, isVisited, type ResponseStatus } from "@/lib/palette";
import { MathText } from "@/components/math-text";
import { QuestionImage } from "@/components/exam/question-image";
import { cn } from "@/lib/utils";

type Answer = { selected: string[]; marked: boolean; visited: boolean };
type SaveState = "saved" | "dirty" | "saving" | "offline";

const STATUS_STYLE: Record<ResponseStatus, string> = {
  NOT_VISITED: "bg-border text-foreground",
  NOT_ANSWERED: "bg-danger text-white",
  ANSWERED: "bg-success text-white",
  MARKED_FOR_REVIEW: "bg-purple-600 text-white",
  ANSWERED_MARKED: "bg-purple-600 text-white ring-2 ring-success ring-offset-1",
};
const STATUS_LABEL: Record<ResponseStatus, string> = {
  NOT_VISITED: "Not visited", NOT_ANSWERED: "Not answered", ANSWERED: "Answered", MARKED_FOR_REVIEW: "Marked for review", ANSWERED_MARKED: "Answered & marked",
};

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h > 0 ? `${h}:` : ""}${String(m).padStart(h > 0 ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
};

function SaveBadge({ state }: { state: SaveState }) {
  return (
    <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex" aria-live="polite">
      {state === "saving" && <><Loader2 className="size-3.5 animate-spin" />Saving…</>}
      {state === "saved" && <><Check className="size-3.5 text-success" />All answers saved</>}
      {state === "dirty" && <>Unsaved changes…</>}
      {state === "offline" && <span className="flex items-center gap-1.5 text-danger"><CloudOff className="size-3.5" />Offline — retrying</span>}
    </span>
  );
}

/** Counts down a deadline held in a ref (monotonic clock) so ticking never re-renders the whole exam. */
function ExamTimer({ deadline, initialMs, onExpire }: { deadline: React.RefObject<number>; initialMs: number; onExpire: () => void }) {
  const [left, setLeft] = useState(initialMs);
  const warned = useRef({ five: false, one: false });
  const expired = useRef(false);
  useEffect(() => {
    const id = setInterval(() => {
      const ms = Math.max(0, deadline.current - monoNow());
      setLeft(ms);
      if (ms <= 300_000 && !warned.current.five && ms > 60_000) { warned.current.five = true; toast.warning("5 minutes remaining"); }
      if (ms <= 60_000 && !warned.current.one && ms > 0) { warned.current.one = true; toast.error("1 minute remaining — your test will be submitted automatically"); }
      if (ms <= 0 && !expired.current) { expired.current = true; onExpire(); }
    }, 250);
    return () => clearInterval(id);
  }, [deadline, onExpire]);
  return (
    <div role="timer" aria-live="off" aria-label="Time remaining" className={cn("rounded-lg px-3 py-1.5 font-mono text-lg font-semibold tabular-nums", left <= 300_000 ? "bg-danger/10 text-danger" : "bg-surface-2 text-foreground")}>
      {mmss(left)}
    </div>
  );
}

export function ExamClient({ payload }: { payload: ExamPayload }) {
  const router = useRouter();
  const { attemptId, questions, sections } = payload;
  const storageKey = `exam:pending:${attemptId}`;

  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(questions.map((q) => {
      const r = payload.responses[q.id];
      return [q.id, { selected: r?.selected ?? [], marked: r ? isMarked(r.status) : false, visited: r ? isVisited(r.status) || r.selected.length > 0 : false }];
    })),
  );
  const [index, setIndex] = useState(0);
  const [save, setSave] = useState<SaveState>("saved");
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // ── server-authoritative clock: remaining time comes from the server, ticked locally on a monotonic clock
  const deadline = useRef(0); // set on mount (monotonic ms); resynced from every save response

  // ── autosave plumbing (refs: mutated outside render)
  const pending = useRef(new Map<string, SaveUpdate>());
  const flushing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoff = useRef(1000);
  const time = useRef<Record<string, number>>(Object.fromEntries(questions.map((q) => [q.id, payload.responses[q.id]?.timeSpentSeconds ?? 0])));
  const enteredAt = useRef(0);
  const submitted = useRef(false);
  const current = questions[index];

  const persist = useCallback(() => {
    try {
      if (pending.current.size) localStorage.setItem(storageKey, JSON.stringify([...pending.current.values()]));
      else localStorage.removeItem(storageKey);
    } catch { /* storage unavailable: server copy still works */ }
  }, [storageKey]);

  const flushRef = useRef<() => Promise<boolean>>(async () => true);
  const schedule = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), ms);
  }, []);

  const flush = useCallback(async (): Promise<boolean> => {
    if (flushing.current) return false;
    if (pending.current.size === 0) { setSave("saved"); return true; }
    flushing.current = true;
    setSave("saving");
    const all = [...pending.current.values()];
    const batch = all.slice(0, 50);
    for (const u of batch) pending.current.delete(u.testQuestionId);
    try {
      const res = await api<{ remainingMs: number }>("PUT", `/api/attempts/${attemptId}/responses`, { updates: batch });
      deadline.current = monoNow() + res.remainingMs; // resync with the server's clock
      backoff.current = 1000;
      persist();
      setSave(pending.current.size ? "dirty" : "saved");
      if (pending.current.size) schedule(0);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) { // expired or already submitted: nothing more to save
        try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
        router.replace(`/attempt/${attemptId}/result`);
        return true;
      }
      if (e instanceof ApiError && (e.status === 400 || e.status === 404)) { // will never succeed: drop, don't loop
        toast.error(`Could not save an answer: ${describeError(e)}`);
        persist(); setSave(pending.current.size ? "dirty" : "saved");
        return false;
      }
      for (const u of batch) pending.current.set(u.testQuestionId, { ...u, ...pending.current.get(u.testQuestionId) }); // keep; newer edits win
      persist();
      setSave("offline");
      schedule(backoff.current);
      backoff.current = Math.min(backoff.current * 2, 15_000);
      return false;
    } finally {
      flushing.current = false;
    }
  }, [attemptId, persist, router, schedule, storageKey]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  const enqueue = useCallback((tq: string, patch: Omit<SaveUpdate, "testQuestionId">) => {
    pending.current.set(tq, { ...(pending.current.get(tq) ?? { testQuestionId: tq }), ...patch });
    persist();
    setSave((s) => (s === "offline" ? s : "dirty"));
    if (!flushing.current) schedule(400);
  }, [persist, schedule]);

  const elapsedOn = (tq: string) => time.current[tq] + Math.floor((monoNow() - enteredAt.current) / 1000);
  const commitTime = useCallback((tq: string) => {
    time.current[tq] += Math.floor((monoNow() - enteredAt.current) / 1000);
    enteredAt.current = monoNow();
    enqueue(tq, { timeSpentSeconds: time.current[tq] });
  }, [enqueue]);

  // ── mount: restore unsent edits from a previous page load, mark Q1 visited, wire lifecycle events
    const currentIndex = useRef(0);
  const commitTimeRef = useRef(commitTime);
  useEffect(() => { currentIndex.current = index; commitTimeRef.current = commitTime; });
  useEffect(() => {
    enteredAt.current = monoNow();
    deadline.current = monoNow() + payload.remainingMs;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const restored = JSON.parse(raw) as SaveUpdate[];
        setAnswers((prev) => {
          const next = { ...prev };
          for (const u of restored) {
            const a = next[u.testQuestionId]; if (!a) continue;
            next[u.testQuestionId] = { selected: u.selectedOptionIds ?? a.selected, marked: u.marked ?? a.marked, visited: a.visited || !!u.visited || (u.selectedOptionIds?.length ?? 0) > 0 };
            pending.current.set(u.testQuestionId, { ...(pending.current.get(u.testQuestionId) ?? { testQuestionId: u.testQuestionId }), ...u });
          }
          return next;
        });
        if (restored.length) toast.info("Restored answers you had not finished saving");
      }
    } catch { /* corrupt storage is ignored */ }
    const first = questions[0];
    if (first && !payload.responses[first.id]?.selected.length && !isVisited(payload.responses[first.id]?.status ?? "NOT_VISITED")) {
      setAnswers((p) => ({ ...p, [first.id]: { ...p[first.id], visited: true } }));
      pending.current.set(first.id, { testQuestionId: first.id, visited: true });
    }
    if (pending.current.size) schedule(300);

    const onHide = () => { if (document.visibilityState === "hidden" && pending.current.size) void flushRef.current(); };
    const onOnline = () => { backoff.current = 1000; void flushRef.current(); };
    const onUnload = (e: BeforeUnloadEvent) => { if (!submitted.current && pending.current.size) e.preventDefault(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeunload", onUnload);
    const heartbeat = setInterval(() => { // keep time-on-question fresh even if the student sits on one question
      const q = questions[currentIndex.current];
      if (q && !submitted.current) commitTimeRef.current(q.id);
    }, 30_000);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeunload", onUnload);
      clearInterval(heartbeat);
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only by design
  }, []);

  // ── navigation
  const go = (i: number) => {
    if (i < 0 || i >= questions.length || i === index) return;
    commitTime(current.id);
    const next = questions[i];
    setIndex(i);
    setPaletteOpen(false);
    enteredAt.current = monoNow();
    if (!answers[next.id].visited) {
      setAnswers((p) => ({ ...p, [next.id]: { ...p[next.id], visited: true } }));
      enqueue(next.id, { visited: true });
    }
  };

  // ── answering
  const choose = (optId: string) => {
    const cur = answers[current.id];
    const selected = current.type === "MULTI_MCQ" ? (cur.selected.includes(optId) ? cur.selected.filter((x) => x !== optId) : [...cur.selected, optId]) : [optId];
    setAnswers((p) => ({ ...p, [current.id]: { ...cur, selected, visited: true } }));
    enqueue(current.id, { selectedOptionIds: selected, visited: true, timeSpentSeconds: elapsedOn(current.id) });
  };
  const clear = () => {
    setAnswers((p) => ({ ...p, [current.id]: { ...p[current.id], selected: [] } }));
    enqueue(current.id, { selectedOptionIds: [], timeSpentSeconds: elapsedOn(current.id) });
  };
  const setMarked = (marked: boolean) => {
    setAnswers((p) => ({ ...p, [current.id]: { ...p[current.id], marked } }));
    enqueue(current.id, { marked, timeSpentSeconds: elapsedOn(current.id) });
  };

  // ── submit (manual or timer-driven). Always flushes first; server also scores only what it has saved.
  const submit = useCallback(async (auto = false) => {
    if (submitted.current) return;
    submitted.current = true;
    setSubmitting(true); setConfirming(false);
    if (auto) toast.info("Time is up — submitting your test…");
    const q = questions[currentIndex.current];
    if (q) commitTimeRef.current(q.id);
    for (let i = 0; i < 3 && pending.current.size > 0; i++) { await flushRef.current(); if (pending.current.size) await new Promise((r) => setTimeout(r, 400)); }
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await api<{ resultUrl: string }>("POST", `/api/attempts/${attemptId}/submit`);
        try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
        router.replace(r.resultUrl);
        return;
      } catch (e) {
        if (!auto && attempt >= 1) { toast.error(`Could not submit: ${describeError(e)}`); submitted.current = false; setSubmitting(false); return; }
        await new Promise((r) => setTimeout(r, 2500)); // timer-driven submit keeps retrying (offline at the buzzer)
      }
    }
  }, [attemptId, questions, router, storageKey]);
  const onExpire = useCallback(() => void submit(true), [submit]);

  // ── derived UI data
  const statusOf = (qid: string) => { const a = answers[qid]; return deriveStatus({ visited: a.visited, answered: a.selected.length > 0, marked: a.marked }); };
  const counts = useMemo(() => {
    const c: Record<ResponseStatus, number> = { NOT_VISITED: 0, NOT_ANSWERED: 0, ANSWERED: 0, MARKED_FOR_REVIEW: 0, ANSWERED_MARKED: 0 };
    for (const q of questions) c[deriveStatus({ visited: answers[q.id].visited, answered: answers[q.id].selected.length > 0, marked: answers[q.id].marked })]++;
    return c;
  }, [answers, questions]);
  const groups = useMemo(() => {
    const names = new Map(sections.map((s) => [s.id, s.name]));
    const out: { id: string | null; name: string; items: number[] }[] = [];
    questions.forEach((q, i) => {
      let g = out.find((x) => x.id === q.sectionId);
      if (!g) { g = { id: q.sectionId, name: q.sectionId ? (names.get(q.sectionId) ?? "Section") : "General", items: [] }; out.push(g); }
      g.items.push(i);
    });
    return out;
  }, [questions, sections]);
  const activeGroup = groups.find((g) => g.id === current.sectionId) ?? groups[0];

  // Keep the current question's number visible inside the side palette (scrolls only the palette, never the page).
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = asideRef.current?.querySelector<HTMLElement>("[data-palette-grid]");
    const btn = box?.querySelector<HTMLElement>("[data-current]");
    if (!box || !btn) return;
    const b = btn.getBoundingClientRect(), c = box.getBoundingClientRect();
    if (b.top < c.top) box.scrollTop -= c.top - b.top + 8;
    else if (b.bottom > c.bottom) box.scrollTop += b.bottom - c.bottom + 8;
  }, [index]);
  const sel = answers[current.id].selected;
  const marked = answers[current.id].marked;

  // Only the grid of question numbers scrolls; the legend stays in view below it.
  const palette = (gridClass: string) => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div data-palette-grid className={cn("min-h-0 overflow-y-auto overscroll-contain p-1", gridClass)}>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 lg:grid-cols-5">
          {activeGroup.items.map((i) => {
            const st = statusOf(questions[i].id);
            return (
              <button key={questions[i].id} onClick={() => go(i)} aria-label={`Question ${i + 1}: ${STATUS_LABEL[st]}`} aria-current={i === index ? "true" : undefined} data-current={i === index || undefined}
                className={cn("grid h-9 place-items-center rounded-md text-sm font-medium transition-transform hover:scale-105", STATUS_STYLE[st], i === index && "outline-2 outline-offset-2 outline-brand")}>
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>
      <dl className="mt-3 grid shrink-0 grid-cols-2 gap-x-2 gap-y-1.5 border-t border-border pt-3 text-xs">
        {(Object.keys(STATUS_LABEL) as ResponseStatus[]).map((st) => (
          <div key={st} className="flex items-center gap-1.5"><span className={cn("grid size-5 place-items-center rounded text-[10px] font-semibold", STATUS_STYLE[st])}>{counts[st]}</span><dt className="text-muted">{STATUS_LABEL[st]}</dt></div>
        ))}
      </dl>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden select-none">
      <header className="z-20 shrink-0 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5">
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold sm:text-base">{payload.testTitle}</h1>
          <SaveBadge state={save} />
          <ExamTimer deadline={deadline} initialMs={payload.remainingMs} onExpire={onExpire} />
          <Button size="sm" variant="secondary" className="lg:hidden" onClick={() => setPaletteOpen(true)} aria-label="Open question palette"><PanelRightOpen /></Button>
          <Button size="sm" onClick={() => setConfirming(true)} disabled={submitting}><Send />Submit</Button>
        </div>
        {groups.length > 1 && (
          <nav aria-label="Sections" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2">
            {groups.map((g) => (
              <button key={g.id ?? "none"} onClick={() => go(g.items[0])} aria-current={g === activeGroup ? "true" : undefined}
                className={cn("whitespace-nowrap rounded-md px-3 py-1 text-sm", g === activeGroup ? "bg-brand text-white" : "text-muted hover:bg-surface-2")}>
                {g.name} <span className="text-xs opacity-80">({g.items.length})</span>
              </button>
            ))}
          </nav>
        )}
      </header>

      <div className="mx-auto grid min-h-0 w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-[1fr_300px]">
        <main className="flex min-h-0 min-w-0 flex-col rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]">
          <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
            <p className="font-semibold">Question {current.number} <span className="font-normal text-muted">of {questions.length}</span></p>
            <p className="text-xs"><span className="rounded bg-success/10 px-2 py-0.5 font-medium text-success">+{current.marks}</span>{" "}<span className="rounded bg-danger/10 px-2 py-0.5 font-medium text-danger">−{current.negativeMarks}</span></p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5" key={current.id}>
            <p className="whitespace-pre-wrap text-base leading-relaxed"><MathText text={current.statement} /></p>
            {current.imageUrl && <QuestionImage src={current.imageUrl} alt="Question diagram" className="mt-4 max-h-72 rounded-lg border border-border" />}
            {current.type === "MULTI_MCQ" && <p className="mt-3 text-xs font-medium text-brand">Select all correct options</p>}
            <fieldset className="mt-5 space-y-2.5">
              <legend className="sr-only">Answer options</legend>
              {current.options.map((o, i) => {
                const checked = sel.includes(o.id);
                return (
                  <label key={o.id} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 text-sm transition-colors", checked ? "border-brand bg-brand/5" : "border-border hover:bg-surface-2")}>
                    <input type={current.type === "MULTI_MCQ" ? "checkbox" : "radio"} name={`q-${current.id}`} checked={checked} onChange={() => choose(o.id)} className="mt-0.5 size-4 accent-[var(--brand)]" />
                    <span className="font-medium text-muted">{String.fromCharCode(65 + i)}.</span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap"><MathText text={o.text} />{o.imageUrl && <QuestionImage src={o.imageUrl} alt={`Option ${String.fromCharCode(65 + i)}`} className="mt-2 max-h-40 rounded" />}</span>
                  </label>
                );
              })}
            </fieldset>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
            <div className="flex flex-wrap gap-2">
              <Button variant={marked ? "default" : "secondary"} size="sm" onClick={() => setMarked(!marked)} aria-pressed={marked}><Flag />{marked ? "Marked for review" : "Mark for review"}</Button>
              <Button variant="secondary" size="sm" onClick={clear} disabled={sel.length === 0}><Eraser />Clear response</Button>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => go(index - 1)} disabled={index === 0}><ChevronLeft />Previous</Button>
              {index < questions.length - 1
                ? <Button size="sm" onClick={() => go(index + 1)}>Save &amp; Next<ChevronRight /></Button>
                : <Button size="sm" onClick={() => setConfirming(true)}><Send />Finish</Button>}
            </div>
          </div>
        </main>

        <aside ref={asideRef} className="hidden min-h-0 lg:flex">
          <div className="flex min-h-0 w-full flex-col rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-[var(--shadow-card)]">
            <p className="mb-3 shrink-0 text-sm font-semibold">{activeGroup.name} <span className="font-normal text-muted">· {activeGroup.items.length} questions</span></p>
            {palette("flex-1")}
          </div>
        </aside>
      </div>

      <Modal open={paletteOpen} onClose={() => setPaletteOpen(false)} title={`Question palette — ${activeGroup.name}`}>{palette("max-h-[55dvh]")}</Modal>

      <Modal open={confirming} onClose={() => setConfirming(false)} title="Submit your test?">
        <p className="text-sm text-muted">You cannot change your answers after submitting.</p>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
          {(Object.keys(STATUS_LABEL) as ResponseStatus[]).map((st) => (
            <div key={st} className="flex items-center justify-between rounded-lg border border-border px-3 py-2"><dt className="flex items-center gap-2"><span className={cn("size-3 rounded", STATUS_STYLE[st])} />{STATUS_LABEL[st]}</dt><dd className="font-semibold">{counts[st]}</dd></div>
          ))}
        </dl>
        {counts.NOT_VISITED + counts.NOT_ANSWERED + counts.MARKED_FOR_REVIEW > 0 && (
          <p className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-xs text-amber-800">{counts.NOT_VISITED + counts.NOT_ANSWERED} question(s) unanswered{counts.MARKED_FOR_REVIEW + counts.ANSWERED_MARKED > 0 ? `, ${counts.MARKED_FOR_REVIEW + counts.ANSWERED_MARKED} marked for review` : ""}.</p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirming(false)}><X />Keep working</Button>
          <Button onClick={() => void submit(false)} disabled={submitting}>{submitting ? "Submitting…" : "Submit test"}</Button>
        </div>
      </Modal>

      {submitting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 backdrop-blur-sm" role="alert">
          <div className="flex items-center gap-3 rounded-xl bg-surface px-6 py-4 shadow-xl"><Loader2 className="size-5 animate-spin text-brand" />Submitting your answers…</div>
        </div>
      )}
    </div>
  );
}
