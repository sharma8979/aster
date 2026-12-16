"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, Plus, Save, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/admin/action-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ImportFromFile } from "@/components/admin/import-from-file";
import type { PlacedQuestion } from "@/components/admin/extraction-review";
import { api, describeError } from "@/lib/api/client";
import { optionLabel } from "@/lib/question-rules";

export type BuilderQuestion = { label: string; text: string; isCorrect: boolean };
export type BuilderItem = {
  questionId: string; sectionIndex: number; marks: number; negativeMarks: number;
  statement: string; subject: string | null; topic: string | null; options: BuilderQuestion[];
};
export type BuilderTest = {
  id: string; seriesId: string; title: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; instructions: string | null;
  durationMinutes: number; defaultMarks: number; defaultNegative: number; shuffleQuestions: boolean; shuffleOptions: boolean; isFreePreview: boolean;
  attempts: number; sections: { name: string; durationMinutes: number | null }[]; items: BuilderItem[];
};
type SearchHit = { id: string; statement: string; subject: string | null; topic: string | null; difficulty?: "EASY" | "MEDIUM" | "HARD"; marks: string; negativeMarks: string; options: { label: string; text: string; isCorrect: boolean }[] };
type QPage = { items: SearchHit[]; total: number; page: number; totalPages: number };
const shuffle = <T,>(a: T[]) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

export function TestBuilder({ test }: { test: BuilderTest }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const locked = test.status === "PUBLISHED" || test.attempts > 0;
  const lockReason = test.attempts > 0 ? "Students have attempted this test, so its questions are frozen." : "Unpublish this test to change its questions.";

  // ── settings
  const [s, setS] = useState({
    title: test.title, instructions: test.instructions ?? "", durationMinutes: test.durationMinutes, defaultMarks: test.defaultMarks,
    defaultNegative: test.defaultNegative, shuffleQuestions: test.shuffleQuestions, shuffleOptions: test.shuffleOptions, isFreePreview: test.isFreePreview,
  });
  const [savedSettings, setSavedSettings] = useState(s);
  const settingsDirty = JSON.stringify(s) !== JSON.stringify(savedSettings);
  const settingsProblem = s.title.trim().length < 3 ? "Title needs at least 3 characters" : !(s.durationMinutes >= 1) ? "Duration must be at least 1 minute" : !(s.defaultMarks > 0) ? "Default marks must be above 0" : s.defaultNegative < 0 || s.defaultNegative > s.defaultMarks ? "Default negative marks must be between 0 and the default marks" : "";
  const saveSettings = () =>
    start(async () => {
      if (settingsProblem) return void toast.error(settingsProblem);
      try {
        const body = test.attempts > 0
          ? { title: s.title, instructions: s.instructions || null, shuffleQuestions: s.shuffleQuestions, shuffleOptions: s.shuffleOptions, isFreePreview: s.isFreePreview }
          : { ...s, instructions: s.instructions || null };
        await api("PATCH", `/api/admin/tests/${test.id}`, body);
        setSavedSettings(s); toast.success("Settings saved"); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    });

  // ── structure
  const [sections, setSections] = useState(test.sections.length ? test.sections : [{ name: "Section 1", durationMinutes: null }]);
  const [items, setItems] = useState<BuilderItem[]>(test.items);
  const snapshot = (sec = sections, it = items) => JSON.stringify([sec, it.map((i) => [i.questionId, i.sectionIndex, i.marks, i.negativeMarks])]);
  const [saved, setSaved] = useState(() => snapshot());
  const dirty = snapshot() !== saved;
  const total = useMemo(() => items.reduce((n, i) => n + i.marks, 0), [items]);
  const badMarks = items.filter((i) => !(i.marks > 0) || i.negativeMarks < 0 || i.negativeMarks > i.marks);
  const emptySections = sections.map((x, k) => ({ x, k })).filter(({ k }) => !items.some((i) => i.sectionIndex === k));
  useEffect(() => {
    if (!dirty && !settingsDirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty, settingsDirty]);

  const move = (i: number, d: -1 | 1) => setItems((cur) => { const j = i + d; if (j < 0 || j >= cur.length) return cur; const n = [...cur]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const patchItem = (i: number, p: Partial<BuilderItem>) => setItems((cur) => cur.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const removeSection = (idx: number) => {
    if (sections.length === 1) return;
    setSections((cur) => cur.filter((_, k) => k !== idx));
    setItems((cur) => cur.map((it) => ({ ...it, sectionIndex: it.sectionIndex === idx ? 0 : it.sectionIndex > idx ? it.sectionIndex - 1 : it.sectionIndex })));
  };

  const saveStructure = () =>
    start(async () => {
      if (items.length === 0) return void toast.error("Add at least one question first");
      if (badMarks.length) return void toast.error(`Fix the marks on ${badMarks.length} question(s): negative marks cannot exceed marks`);
      try {
        await api("PUT", `/api/admin/tests/${test.id}/structure`, {
          sections: sections.map((x) => ({ name: x.name.trim() || "Section", durationMinutes: x.durationMinutes ?? null })),
          questions: items.map((i) => ({ questionId: i.questionId, sectionIndex: i.sectionIndex, marks: i.marks, negativeMarks: i.negativeMarks })),
        });
        setSaved(snapshot()); toast.success("Questions saved"); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    });

  // ── question search
  const [q, setQ] = useState("");
  const [subject, setSubject] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hitInfo, setHitInfo] = useState({ total: 0, page: 1, totalPages: 1 });
  const [searching, setSearching] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [targetSection, setTargetSection] = useState(0);
  const qs = (page: number, size = 20) =>
    `/api/admin/questions?status=APPROVED&pageSize=${size}&page=${page}${q ? `&q=${encodeURIComponent(q)}` : ""}${subject.trim() ? `&subject=${encodeURIComponent(subject.trim())}` : ""}${difficulty ? `&difficulty=${difficulty}` : ""}`;
  useEffect(() => {
    if (locked) return;
    let stale = false;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await api<QPage>("GET", qs(1));
        if (!stale) { setHits(r.items); setHitInfo({ total: r.total, page: r.page, totalPages: r.totalPages }); }
      } catch { if (!stale) { setHits([]); setHitInfo({ total: 0, page: 1, totalPages: 1 }); } } finally { if (!stale) setSearching(false); }
    }, 300);
    return () => { stale = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, subject, difficulty, locked, refreshTick]);
  const loadMore = async () => {
    setSearching(true);
    try {
      const r = await api<QPage>("GET", qs(hitInfo.page + 1));
      setHits((cur) => [...cur, ...r.items.filter((x) => !cur.some((c) => c.id === x.id))]);
      setHitInfo({ total: r.total, page: r.page, totalPages: r.totalPages });
    } catch (e) { toast.error(describeError(e)); } finally { setSearching(false); }
  };
  const inTest = new Set(items.map((i) => i.questionId));
  const toItem = (h: SearchHit): BuilderItem => ({
    questionId: h.id, sectionIndex: Math.min(targetSection, sections.length - 1), marks: s.defaultMarks, negativeMarks: s.defaultNegative,
    statement: h.statement, subject: h.subject, topic: h.topic, options: h.options.map((o) => ({ label: o.label, text: o.text, isCorrect: o.isCorrect })),
  });
  const add = (h: SearchHit) => setItems((cur) => (cur.some((c) => c.questionId === h.id) ? cur : [...cur, toItem(h)]));
  const addAllShown = () => {
    const fresh = hits.filter((h) => !inTest.has(h.id));
    if (!fresh.length) return void toast.info("Everything shown is already in the test");
    setItems((cur) => [...cur, ...fresh.map(toItem)]);
    toast.success(`Added ${fresh.length} question${fresh.length > 1 ? "s" : ""}`);
  };

  // ── questions that came from an uploaded file: add them to the test and save straight away
  const addPlaced = async (placed: PlacedQuestion[]) => {
    const fresh = placed.filter((p) => !inTest.has(p.id)).map((p): BuilderItem => ({
      questionId: p.id, sectionIndex: Math.min(targetSection, sections.length - 1), marks: s.defaultMarks, negativeMarks: s.defaultNegative,
      statement: p.statement, subject: p.subject, topic: p.topic, options: p.options,
    }));
    if (!fresh.length) return;
    const next = [...items, ...fresh];
    setItems(next);
    if (settingsProblem || next.some((i) => !(i.marks > 0) || i.negativeMarks < 0 || i.negativeMarks > i.marks)) return void toast.info("Added. Fix the marks, then press Save questions.");
    try {
      await api("PUT", `/api/admin/tests/${test.id}/structure`, {
        sections: sections.map((x) => ({ name: x.name.trim() || "Section", durationMinutes: x.durationMinutes ?? null })),
        questions: next.map((i) => ({ questionId: i.questionId, sectionIndex: i.sectionIndex, marks: i.marks, negativeMarks: i.negativeMarks })),
      });
      setSaved(snapshot(sections, next));
      router.refresh();
    } catch (e) { toast.error(`Added, but saving failed: ${describeError(e)}`); }
  };

  // ── auto-fill: pick random approved questions that match the filters
  const [autoCount, setAutoCount] = useState(10);
  const [autoBusy, setAutoBusy] = useState(false);
  const autoFill = async () => {
    setAutoBusy(true);
    try {
      const first = await api<QPage>("GET", qs(1, 100));
      let pool = first.items;
      if (first.totalPages > 1) {
        const rest = shuffle(Array.from({ length: first.totalPages - 1 }, (_, i) => i + 2)).slice(0, 4);
        const more = await Promise.all(rest.map((p) => api<QPage>("GET", qs(p, 100))));
        pool = pool.concat(more.flatMap((m) => m.items));
      }
      const fresh = shuffle(pool.filter((h) => !inTest.has(h.id))).slice(0, Math.max(1, autoCount));
      if (!fresh.length) return void toast.error("No unused approved questions match these filters");
      setItems((cur) => [...cur, ...fresh.map(toItem)]);
      toast.success(fresh.length < autoCount ? `Added ${fresh.length} (only that many matched)` : `Added ${fresh.length} random questions`);
    } catch (e) { toast.error(describeError(e)); } finally { setAutoBusy(false); }
  };

  const [preview, setPreview] = useState(false);
  const [showAnswers, setShowAnswers] = useState(false);

  return (
    <div className="space-y-6">
      {locked && <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"><Lock className="size-4" />{lockReason}</div>}

      <Card className="p-5">
        <h2 className="font-semibold">Settings</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2"><Input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} /></Field>
          <Field label="Duration (minutes)"><Input type="number" min={1} value={s.durationMinutes} disabled={test.attempts > 0} onChange={(e) => setS({ ...s, durationMinutes: Number(e.target.value) })} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Default marks"><Input type="number" step="0.25" value={s.defaultMarks} disabled={test.attempts > 0} onChange={(e) => setS({ ...s, defaultMarks: Number(e.target.value) })} /></Field>
            <Field label="Default negative"><Input type="number" step="0.25" value={s.defaultNegative} disabled={test.attempts > 0} onChange={(e) => setS({ ...s, defaultNegative: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Instructions shown to students" className="sm:col-span-2"><Textarea value={s.instructions} onChange={(e) => setS({ ...s, instructions: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><Checkbox checked={s.shuffleQuestions} onChange={(e) => setS({ ...s, shuffleQuestions: e.target.checked })} />Randomize question order</label>
          <label className="flex items-center gap-2"><Checkbox checked={s.shuffleOptions} onChange={(e) => setS({ ...s, shuffleOptions: e.target.checked })} />Randomize options</label>
          <label className="flex items-center gap-2"><Checkbox checked={s.isFreePreview} onChange={(e) => setS({ ...s, isFreePreview: e.target.checked })} />Free preview in a paid series</label>
          <span className="ml-auto text-xs text-warning">{settingsProblem || (settingsDirty ? "Unsaved settings" : "")}</span>
          <Button onClick={saveSettings} disabled={pending || !settingsDirty || !!settingsProblem}><Save />Save settings</Button>
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Sections</h2>
            <p className="text-xs text-muted">Students navigate section by section. Leave the section timer empty to share the test timer.</p>
          </div>
          <Button variant="secondary" size="sm" disabled={locked || sections.length >= 10} onClick={() => setSections([...sections, { name: `Section ${sections.length + 1}`, durationMinutes: null }])}><Plus />Add section</Button>
        </div>
        <div className="mt-3 space-y-2">
          {sections.map((sec, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input aria-label={`Section ${i + 1} name`} value={sec.name} disabled={locked} onChange={(e) => setSections(sections.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
              <Input aria-label="Section minutes" type="number" min={1} placeholder="min" className="w-24" value={sec.durationMinutes ?? ""} disabled={locked}
                onChange={(e) => setSections(sections.map((x, k) => (k === i ? { ...x, durationMinutes: e.target.value ? Number(e.target.value) : null } : x)))} />
              <Badge>{items.filter((x) => x.sectionIndex === i).length} Q</Badge>
              <Button variant="ghost" size="icon" aria-label="Remove section" disabled={locked || sections.length === 1} onClick={() => removeSection(i)}><Trash2 /></Button>
            </div>
          ))}
        </div>
        {!locked && emptySections.length > 0 && items.length > 0 && (
          <p className="mt-3 text-xs text-warning">Empty section{emptySections.length > 1 ? "s" : ""}: {emptySections.map(({ x, k }) => x.name || `Section ${k + 1}`).join(", ")}. Add questions to {emptySections.length > 1 ? "them" : "it"} or remove {emptySections.length > 1 ? "them" : "it"}; students would otherwise see an empty section.</p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Questions in this test ({items.length})</h2>
            <span className="text-sm text-muted">Total <strong className="text-foreground">{total}</strong> marks</span>
          </div>
          <ol className="mt-3 space-y-2">
            {items.map((it, i) => (
              <li key={it.questionId} className="rounded-lg border border-border p-3">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 w-6 shrink-0 text-sm font-medium text-muted">{i + 1}.</span>
                  <p className="line-clamp-2 flex-1 text-sm">{it.statement}</p>
                  <div className="flex shrink-0">
                    <Button variant="ghost" size="icon" aria-label="Move up" disabled={locked || i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                    <Button variant="ghost" size="icon" aria-label="Move down" disabled={locked || i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                    <Button variant="ghost" size="icon" aria-label="Remove" disabled={locked} onClick={() => setItems(items.filter((_, k) => k !== i))}><Trash2 /></Button>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 pl-8 text-xs">
                  <Select aria-label="Section" className="h-8 w-40 text-xs" value={it.sectionIndex} disabled={locked} onChange={(e) => patchItem(i, { sectionIndex: Number(e.target.value) })}>
                    {sections.map((sec, k) => <option key={k} value={k}>{sec.name || `Section ${k + 1}`}</option>)}
                  </Select>
                  <label className="flex items-center gap-1">+<Input aria-label="Marks" type="number" step="0.25" min={0.25} className="h-8 w-20 text-xs" aria-invalid={!(it.marks > 0)} value={it.marks} disabled={locked} onChange={(e) => patchItem(i, { marks: Number(e.target.value) })} /></label>
                  <label className="flex items-center gap-1">−<Input aria-label="Negative marks" type="number" step="0.25" min={0} className="h-8 w-20 text-xs" aria-invalid={it.negativeMarks < 0 || it.negativeMarks > it.marks} value={it.negativeMarks} disabled={locked} onChange={(e) => patchItem(i, { negativeMarks: Number(e.target.value) })} /></label>
                  {(it.negativeMarks > it.marks || !(it.marks > 0)) && <span className="text-danger">Negative marks cannot exceed marks</span>}
                </div>
              </li>
            ))}
            {items.length === 0 && <li className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">No questions yet. Import them from a file (PDF, Word, Excel, CSV or text) with “Import questions from a file”.</li>}
          </ol>
          {!locked && (
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-xs text-warning">{dirty ? "Unsaved changes" : ""}</span>
              <Button onClick={saveStructure} disabled={pending || !dirty || badMarks.length > 0}><Save />Save questions</Button>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 className="font-semibold">Add questions</h2><p className="text-xs text-muted">Upload a paper and its questions are read and added for you.</p></div>
            <ImportFromFile disabled={locked} onPlaced={addPlaced} />
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
            <p className="text-xs text-muted">Or reuse questions from earlier uploads · {hitInfo.total} available</p>
            <Button variant="ghost" size="sm" disabled={locked || searching} onClick={() => setRefreshTick((n) => n + 1)}>Refresh</Button>
          </div>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted" />
            <Input className="pl-9" placeholder="Search questions…" value={q} disabled={locked} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Input aria-label="Filter by subject" className="h-8 w-36 text-xs" placeholder="Subject" value={subject} disabled={locked} onChange={(e) => setSubject(e.target.value)} />
            <Select aria-label="Filter by difficulty" className="h-8 w-36 text-xs" value={difficulty} disabled={locked} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="">Any difficulty</option><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option>
            </Select>
            <Select aria-label="Target section" className="h-8 w-44 text-xs" value={targetSection} disabled={locked} onChange={(e) => setTargetSection(Number(e.target.value))}>
              {sections.map((sec, k) => <option key={k} value={k}>Add to: {sec.name || `Section ${k + 1}`}</option>)}
            </Select>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 p-2.5 text-xs">
            <span className="font-medium">Auto-fill</span>
            <Input aria-label="How many random questions" type="number" min={1} max={100} className="h-8 w-20 text-xs" value={autoCount} disabled={locked} onChange={(e) => setAutoCount(Number(e.target.value))} />
            <span className="text-muted">random questions matching the filters above</span>
            <Button size="sm" className="ml-auto" disabled={locked || autoBusy} onClick={autoFill}>{autoBusy ? "Picking…" : "Auto-fill"}</Button>
          </div>
          <ul className="mt-3 space-y-2">
            {hits.map((h) => (
              <li key={h.id} className="flex items-start gap-2 rounded-lg border border-border p-3">
                <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm">{h.statement}</p><p className="mt-0.5 text-xs text-muted">{h.subject ?? "—"}{h.topic ? ` / ${h.topic}` : ""}{h.difficulty ? ` · ${h.difficulty.toLowerCase()}` : ""}</p></div>
                {inTest.has(h.id) ? <Badge tone="success">Added</Badge> : <Button size="sm" variant="secondary" disabled={locked} onClick={() => add(h)}><Plus />Add</Button>}
              </li>
            ))}
            {!searching && hits.length === 0 && (
              <li className="py-6 text-center text-sm text-muted">Nothing from earlier uploads matches. Use “Import questions from a file” above.</li>
            )}
          </ul>
          {hits.length > 0 && (
            <div className="mt-3 flex items-center justify-between gap-2">
              <Button variant="secondary" size="sm" disabled={locked} onClick={addAllShown}>Add all {hits.filter((h) => !inTest.has(h.id)).length} shown</Button>
              {hitInfo.page < hitInfo.totalPages
                ? <Button variant="ghost" size="sm" disabled={searching} onClick={loadMore}>{searching ? "Loading…" : `Load more (${hits.length} of ${hitInfo.total})`}</Button>
                : <span className="text-xs text-muted">All {hitInfo.total} shown</span>}
            </div>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Publishing</h2>
            <ul className="mt-1 space-y-0.5 text-xs">
              {[
                [items.length > 0 && !dirty, items.length === 0 ? "Add at least one question" : dirty ? "Save your question changes" : `${items.length} questions saved`],
                [!settingsDirty, settingsDirty ? "Save your settings" : "Settings saved"],
                [badMarks.length === 0, badMarks.length ? "Fix questions whose negative marks exceed their marks" : "Marking is valid"],
              ].map(([ok, text], i) => <li key={i} className={ok ? "text-muted" : "text-warning"}>{ok ? "✓" : "○"} {text as string}</li>)}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setPreview((v) => !v)}>{preview ? <EyeOff /> : <Eye />}{preview ? "Hide preview" : "Preview exam"}</Button>
            {test.status === "PUBLISHED"
              ? <ActionButton label="Unpublish" method="DELETE" url={`/api/admin/tests/${test.id}/publish`} size="md" confirm="Students will no longer be able to start this test. In-progress attempts are unaffected." success="Test unpublished" />
              : <ActionButton label="Publish test" method="POST" url={`/api/admin/tests/${test.id}/publish`} size="md" variant="default" success="Test published" className={dirty || settingsDirty || items.length === 0 || badMarks.length > 0 ? "pointer-events-none opacity-50" : ""} />}
          </div>
        </div>
      </Card>

      {preview && (
        <Card className="p-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Exam preview</h2>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} />Show correct answers</label></div>
          <p className="mt-1 text-xs text-muted">{s.durationMinutes} min · {items.length} questions · {total} marks · negative marking −{s.defaultNegative} default</p>
          {sections.map((sec, si) => {
            const inSec = items.map((it, idx) => ({ it, idx })).filter((x) => x.it.sectionIndex === si);
            if (!inSec.length) return null;
            return (
              <div key={si} className="mt-5">
                <h3 className="border-b border-border pb-1 text-sm font-semibold uppercase tracking-wide text-muted">{sec.name}</h3>
                {inSec.map(({ it, idx }) => (
                  <div key={it.questionId} className="mt-4">
                    <p className="whitespace-pre-wrap text-sm"><strong>Q{idx + 1}.</strong> {it.statement} <span className="text-xs text-muted">[+{it.marks} / −{it.negativeMarks}]</span></p>
                    <ul className="mt-2 space-y-1.5">
                      {it.options.map((o, oi) => (
                        <li key={oi} className={`flex gap-2 rounded-md border px-3 py-1.5 text-sm ${showAnswers && o.isCorrect ? "border-success bg-success/10" : "border-border"}`}>
                          <span className="font-medium text-muted">{optionLabel(oi)}</span>{o.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
