"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, Layers, Library } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { api, describeError } from "@/lib/api/client";

export type WizardTree = {
  id: string; name: string; status: string;
  examinations: { id: string; name: string; status: string; series: { id: string; title: string }[] }[];
}[];

type Goal = "exam" | "series" | "test";
type Mode = "existing" | "new";

const GOALS: { id: Goal; title: string; text: string; icon: typeof Library }[] = [
  { id: "exam", title: "Examination", text: "A new exam such as “SSC CGL” that will hold test series.", icon: Library },
  { id: "series", title: "Test series", text: "A bundle of tests, free or paid, inside an examination.", icon: Layers },
  { id: "test", title: "Test", text: "One timed test. You add its questions on the next screen.", icon: FileText },
];

/** Segmented "use existing / create new" switch. */
function ModeSwitch({ mode, onChange, canExisting }: { mode: Mode; onChange: (m: Mode) => void; canExisting: boolean }) {
  return (
    <div className="inline-flex rounded-lg border border-border p-0.5 text-sm" role="group">
      {(["existing", "new"] as const).map((m) => (
        <button key={m} type="button" disabled={m === "existing" && !canExisting} onClick={() => onChange(m)} aria-pressed={mode === m}
          className={`rounded-md px-3 py-1 transition-colors disabled:opacity-40 ${mode === m ? "bg-brand text-white" : "hover:bg-surface-2"}`}>
          {m === "existing" ? "Use existing" : "Create new"}
        </button>
      ))}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-6 place-items-center rounded-full bg-brand text-xs font-semibold text-white">{n}</span>
        <h2 className="font-semibold">{title}</h2>
      </div>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

export function CreateWizard({ tree, initialGoal = "test" }: { tree: WizardTree; initialGoal?: Goal }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [goal, setGoal] = useState<Goal>(initialGoal);

  const [catMode, setCatMode] = useState<Mode>(tree.length ? "existing" : "new");
  const [catId, setCatId] = useState(tree[0]?.id ?? "");
  const [catName, setCatName] = useState("");
  const [catPublish, setCatPublish] = useState(true);

  const exams = useMemo(() => tree.find((c) => c.id === catId)?.examinations ?? [], [tree, catId]);
  const examsAvailable = catMode === "existing" && exams.length > 0;
  const [examModeRaw, setExamMode] = useState<Mode>("existing");
  const examMode: Mode = goal === "exam" || !examsAvailable ? "new" : examModeRaw;
  const [examId, setExamId] = useState("");
  const effExamId = exams.some((e) => e.id === examId) ? examId : (exams[0]?.id ?? "");
  const [examName, setExamName] = useState("");
  const [examDesc, setExamDesc] = useState("");
  const [examPublish, setExamPublish] = useState(true);

  const seriesList = useMemo(() => exams.find((e) => e.id === effExamId)?.series ?? [], [exams, effExamId]);
  const seriesAvailable = examMode === "existing" && seriesList.length > 0;
  const [seriesModeRaw, setSeriesMode] = useState<Mode>("existing");
  const seriesMode: Mode = goal === "series" || !seriesAvailable ? "new" : seriesModeRaw;
  const [seriesId, setSeriesId] = useState("");
  const effSeriesId = seriesList.some((s) => s.id === seriesId) ? seriesId : (seriesList[0]?.id ?? "");
  const [sTitle, setSTitle] = useState("");
  const [sDesc, setSDesc] = useState("");
  const [sDifficulty, setSDifficulty] = useState<"EASY" | "MEDIUM" | "HARD">("MEDIUM");
  const [sFree, setSFree] = useState(false);
  const [sPrice, setSPrice] = useState(499);
  const [sValidity, setSValidity] = useState("");

  const [t, setT] = useState({ title: "", duration: 60, marks: 1, negative: 0.25, shuffleQuestions: true, shuffleOptions: true, freePreview: false, instructions: "" });

  const showSeries = goal === "series" || goal === "test";
  const showTest = goal === "test";
  const stepNo = (base: number) => base;

  const problems: string[] = [];
  if (catMode === "existing" && !catId) problems.push("Choose a category");
  if (catMode === "new" && catName.trim().length < 2) problems.push("Enter a category name (2+ characters)");
  if (goal === "exam" || examMode === "new") { if (examName.trim().length < 2) problems.push("Enter an examination name (2+ characters)"); }
  else if (!effExamId) problems.push("Choose an examination");
  if (showSeries && (goal === "series" || seriesMode === "new")) {
    if (sTitle.trim().length < 3) problems.push("Enter a series title (3+ characters)");
    if (!sFree && !(sPrice >= 1)) problems.push("Price must be at least ₹1");
  } else if (showSeries && !effSeriesId) problems.push("Choose a test series");
  if (showTest) {
    if (t.title.trim().length < 3) problems.push("Enter a test title (3+ characters)");
    if (!(t.duration >= 1)) problems.push("Duration must be at least 1 minute");
    if (!(t.marks > 0)) problems.push("Marks per question must be above 0");
    if (t.negative < 0 || t.negative > t.marks) problems.push("Negative marks must be between 0 and the marks per question");
  }

  const submit = () =>
    start(async () => {
      const made: string[] = [];
      try {
        let cId = catId;
        if (catMode === "new") { cId = (await api<{ id: string }>("POST", "/api/admin/categories", { name: catName.trim(), status: catPublish ? "PUBLISHED" : "DRAFT" })).id; made.push("category"); }
        let eId = effExamId;
        if (goal === "exam" || examMode === "new") {
          eId = (await api<{ id: string }>("POST", "/api/admin/examinations", { categoryId: cId, name: examName.trim(), description: examDesc.trim() || null, status: examPublish ? "PUBLISHED" : "DRAFT" })).id; made.push("examination");
        }
        if (goal === "exam") { toast.success("Examination created"); router.push("/admin/exams"); return; }
        let sId = effSeriesId;
        if (goal === "series" || seriesMode === "new") {
          sId = (await api<{ id: string }>("POST", "/api/admin/series", {
            examinationId: eId, title: sTitle.trim(), description: sDesc.trim() || null, difficulty: sDifficulty, isFree: sFree,
            pricePaise: sFree ? 0 : Math.round(sPrice * 100), validityDays: sValidity ? Number(sValidity) : null,
          })).id; made.push("series");
        }
        if (goal === "series") { toast.success("Test series created — add its first test"); router.push(`/admin/series/${sId}`); return; }
        const test = await api<{ id: string }>("POST", "/api/admin/tests", {
          seriesId: sId, title: t.title.trim(), durationMinutes: t.duration, defaultMarks: t.marks, defaultNegative: t.negative,
          shuffleQuestions: t.shuffleQuestions, shuffleOptions: t.shuffleOptions, isFreePreview: t.freePreview, instructions: t.instructions.trim() || null,
        });
        toast.success("Test created — add questions next");
        router.push(`/admin/tests/${test.id}`);
      } catch (e) {
        toast.error(`${describeError(e)}${made.length ? ` (already created: ${made.join(", ")} — choose “Use existing” to continue from there)` : ""}`);
        if (made.length) router.refresh();
      }
    });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-2 text-sm font-medium text-muted">What do you want to create?</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {GOALS.map((g) => (
            <button key={g.id} type="button" onClick={() => setGoal(g.id)} aria-pressed={goal === g.id}
              className={`rounded-xl border p-4 text-left transition-colors ${goal === g.id ? "border-brand bg-brand/5 ring-1 ring-brand" : "border-border hover:bg-surface-2"}`}>
              <g.icon className="mb-2 size-5 text-brand" />
              <p className="font-semibold">{g.title}</p>
              <p className="mt-0.5 text-xs text-muted">{g.text}</p>
            </button>
          ))}
        </div>
      </div>

      <Step n={stepNo(1)} title="Category">
        <ModeSwitch mode={catMode} onChange={setCatMode} canExisting={tree.length > 0} />
        {catMode === "existing" ? (
          <Field label="Category"><Select value={catId} onChange={(e) => setCatId(e.target.value)}>{tree.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status !== "PUBLISHED" ? ` (${c.status.toLowerCase()})` : ""}</option>)}</Select></Field>
        ) : (
          <>
            <Field label="Category name" hint="A broad group, e.g. “Government exams” or “Engineering”."><Input value={catName} onChange={(e) => setCatName(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={catPublish} onChange={(e) => setCatPublish(e.target.checked)} />Visible to students (published)</label>
          </>
        )}
      </Step>

      <Step n={stepNo(2)} title="Examination">
        {goal !== "exam" && <ModeSwitch mode={examMode} onChange={setExamMode} canExisting={examsAvailable} />}
        {examMode === "existing" ? (
          <Field label="Examination"><Select value={effExamId} onChange={(e) => setExamId(e.target.value)}>{exams.map((e) => <option key={e.id} value={e.id}>{e.name}{e.status !== "PUBLISHED" ? ` (${e.status.toLowerCase()})` : ""}</option>)}</Select></Field>
        ) : (
          <>
            <Field label="Examination name"><Input value={examName} onChange={(e) => setExamName(e.target.value)} /></Field>
            <Field label="Description (optional)"><Textarea value={examDesc} onChange={(e) => setExamDesc(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={examPublish} onChange={(e) => setExamPublish(e.target.checked)} />Visible to students (published)</label>
          </>
        )}
        {goal !== "exam" && catMode === "existing" && exams.length === 0 && <p className="text-xs text-muted">This category has no examinations yet, so a new one will be created.</p>}
      </Step>

      {showSeries && (
        <Step n={stepNo(3)} title="Test series">
          {goal === "test" && <ModeSwitch mode={seriesMode} onChange={setSeriesMode} canExisting={seriesAvailable} />}
          {seriesMode === "existing" ? (
            <Field label="Test series"><Select value={effSeriesId} onChange={(e) => setSeriesId(e.target.value)}>{seriesList.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</Select></Field>
          ) : (
            <>
              <Field label="Series title"><Input value={sTitle} onChange={(e) => setSTitle(e.target.value)} /></Field>
              <Field label="Description (optional)"><Textarea value={sDesc} onChange={(e) => setSDesc(e.target.value)} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Difficulty"><Select value={sDifficulty} onChange={(e) => setSDifficulty(e.target.value as typeof sDifficulty)}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></Select></Field>
                <Field label="Access validity (days)" hint="Empty = lifetime"><Input type="number" min={1} value={sValidity} onChange={(e) => setSValidity(e.target.value)} /></Field>
              </div>
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={sFree} onChange={(e) => setSFree(e.target.checked)} />Free series</label>
              {!sFree && <Field label="Price (₹)"><Input type="number" min={1} value={sPrice} onChange={(e) => setSPrice(Number(e.target.value))} /></Field>}
              <p className="text-xs text-muted">The series stays a draft until it has a published test; you publish it from its page.</p>
            </>
          )}
        </Step>
      )}

      {showTest && (
        <Step n={stepNo(4)} title="Test">
          <Field label="Test title"><Input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Duration (minutes)"><Input type="number" min={1} value={t.duration} onChange={(e) => setT({ ...t, duration: Number(e.target.value) })} /></Field>
            <Field label="Marks per question"><Input type="number" step="0.25" min={0.25} value={t.marks} onChange={(e) => setT({ ...t, marks: Number(e.target.value) })} /></Field>
            <Field label="Negative marks"><Input type="number" step="0.25" min={0} value={t.negative} onChange={(e) => setT({ ...t, negative: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Instructions shown before the test (optional)"><Textarea value={t.instructions} onChange={(e) => setT({ ...t, instructions: e.target.value })} /></Field>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={t.shuffleQuestions} onChange={(e) => setT({ ...t, shuffleQuestions: e.target.checked })} />Randomize questions</label>
            <label className="flex items-center gap-2"><Checkbox checked={t.shuffleOptions} onChange={(e) => setT({ ...t, shuffleOptions: e.target.checked })} />Randomize options</label>
            <label className="flex items-center gap-2"><Checkbox checked={t.freePreview} onChange={(e) => setT({ ...t, freePreview: e.target.checked })} />Free preview in a paid series</label>
          </div>
        </Step>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-warning" role="status">{problems[0] ?? ""}</p>
        <Button size="lg" onClick={submit} disabled={pending || problems.length > 0}><Check />{pending ? "Creating…" : goal === "exam" ? "Create examination" : goal === "series" ? "Create series" : "Create test & add questions"}</Button>
      </div>
    </div>
  );
}
