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
type SearchHit = { id: string; statement: string; subject: string | null; topic: string | null; marks: string; negativeMarks: string; options: { label: string; text: string; isCorrect: boolean }[] };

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
  const saveSettings = () =>
    start(async () => {
      try {
        const body = test.attempts > 0
          ? { title: s.title, instructions: s.instructions || null, shuffleQuestions: s.shuffleQuestions, shuffleOptions: s.shuffleOptions, isFreePreview: s.isFreePreview }
          : { ...s, instructions: s.instructions || null };
        await api("PATCH", `/api/admin/tests/${test.id}`, body);
        toast.success("Settings saved"); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    });

  // ── structure
  const [sections, setSections] = useState(test.sections.length ? test.sections : [{ name: "Section 1", durationMinutes: null }]);
  const [items, setItems] = useState<BuilderItem[]>(test.items);
  const snapshot = (sec = sections, it = items) => JSON.stringify([sec, it.map((i) => [i.questionId, i.sectionIndex, i.marks, i.negativeMarks])]);
  const [saved, setSaved] = useState(() => snapshot());
  const dirty = snapshot() !== saved;
  const total = useMemo(() => items.reduce((n, i) => n + i.marks, 0), [items]);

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
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [targetSection, setTargetSection] = useState(0);
  useEffect(() => {
    if (locked) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await api<{ items: SearchHit[] }>("GET", `/api/admin/questions?status=APPROVED&pageSize=10${q ? `&q=${encodeURIComponent(q)}` : ""}`);
        setHits(r.items);
      } catch { setHits([]); } finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, locked]);
  const inTest = new Set(items.map((i) => i.questionId));
  const add = (h: SearchHit) =>
    setItems((cur) => [...cur, {
      questionId: h.id, sectionIndex: Math.min(targetSection, sections.length - 1), marks: s.defaultMarks, negativeMarks: s.defaultNegative,
      statement: h.statement, subject: h.subject, topic: h.topic, options: h.options.map((o) => ({ label: o.label, text: o.text, isCorrect: o.isCorrect })),
    }]);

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
          <Button className="ml-auto" onClick={saveSettings} disabled={pending}><Save />Save settings</Button>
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
                  <label className="flex items-center gap-1">+<Input aria-label="Marks" type="number" step="0.25" min={0.25} className="h-8 w-20 text-xs" value={it.marks} disabled={locked} onChange={(e) => patchItem(i, { marks: Number(e.target.value) })} /></label>
                  <label className="flex items-center gap-1">−<Input aria-label="Negative marks" type="number" step="0.25" min={0} className="h-8 w-20 text-xs" value={it.negativeMarks} disabled={locked} onChange={(e) => patchItem(i, { negativeMarks: Number(e.target.value) })} /></label>
                </div>
              </li>
            ))}
            {items.length === 0 && <li className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">No questions yet. Search the bank on the right and add some.</li>}
          </ol>
          {!locked && (
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-xs text-warning">{dirty ? "Unsaved changes" : ""}</span>
              <Button onClick={saveStructure} disabled={pending || !dirty}><Save />Save questions</Button>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="font-semibold">Add from question bank</h2>
          <p className="text-xs text-muted">Only approved questions appear here.</p>
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted" />
            <Input className="pl-9" placeholder="Search questions…" value={q} disabled={locked} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs"><span className="text-muted">Add to:</span>
            <Select aria-label="Target section" className="h-8 w-44 text-xs" value={targetSection} disabled={locked} onChange={(e) => setTargetSection(Number(e.target.value))}>
              {sections.map((sec, k) => <option key={k} value={k}>{sec.name || `Section ${k + 1}`}</option>)}
            </Select>
          </div>
          <ul className="mt-3 space-y-2">
            {hits.map((h) => (
              <li key={h.id} className="flex items-start gap-2 rounded-lg border border-border p-3">
                <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm">{h.statement}</p><p className="mt-0.5 text-xs text-muted">{h.subject ?? "—"}{h.topic ? ` / ${h.topic}` : ""}</p></div>
                {inTest.has(h.id) ? <Badge tone="success">Added</Badge> : <Button size="sm" variant="secondary" disabled={locked} onClick={() => add(h)}><Plus />Add</Button>}
              </li>
            ))}
            {!searching && hits.length === 0 && <li className="py-6 text-center text-sm text-muted">No approved questions found.</li>}
          </ul>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Publishing</h2><p className="text-xs text-muted">{dirty ? "Save your question changes before publishing." : "Publishing validates that every question is approved."}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setPreview((v) => !v)}>{preview ? <EyeOff /> : <Eye />}{preview ? "Hide preview" : "Preview exam"}</Button>
            {test.status === "PUBLISHED"
              ? <ActionButton label="Unpublish" method="DELETE" url={`/api/admin/tests/${test.id}/publish`} size="md" confirm="Students will no longer be able to start this test. In-progress attempts are unaffected." success="Test unpublished" />
              : <ActionButton label="Publish test" method="POST" url={`/api/admin/tests/${test.id}/publish`} size="md" variant="default" success="Test published" className={dirty ? "pointer-events-none opacity-50" : ""} />}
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
