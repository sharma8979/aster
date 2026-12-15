"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";

type SeriesForm = { examinationId: string; title: string; description: string; difficulty: "EASY" | "MEDIUM" | "HARD"; isFree: boolean; priceRupees: number; validityDays: string };
export type SeriesRow = { id: string; examinationId: string; title: string; description: string | null; difficulty: "EASY" | "MEDIUM" | "HARD"; isFree: boolean; pricePaise: number; validityDays: number | null };

export function SeriesDialog({ examinations, series, defaultExaminationId }: { examinations: { id: string; name: string }[]; series?: SeriesRow; defaultExaminationId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { register, handleSubmit, control, reset, formState: { errors } } = useForm<SeriesForm>({
    defaultValues: series
      ? { examinationId: series.examinationId, title: series.title, description: series.description ?? "", difficulty: series.difficulty, isFree: series.isFree, priceRupees: series.pricePaise / 100, validityDays: series.validityDays?.toString() ?? "" }
      : { examinationId: examinations.find((e) => e.id === defaultExaminationId)?.id ?? examinations[0]?.id ?? "", title: "", description: "", difficulty: "MEDIUM", isFree: false, priceRupees: 499, validityDays: "" },
  });
  const isFree = useWatch({ control, name: "isFree" });

  const submit = handleSubmit((v) =>
    start(async () => {
      const body = {
        ...(series ? {} : { examinationId: v.examinationId }),
        title: v.title, description: v.description || null, difficulty: v.difficulty, isFree: v.isFree,
        pricePaise: v.isFree ? 0 : Math.round(Number(v.priceRupees) * 100),
        validityDays: v.validityDays ? Number(v.validityDays) : null,
      };
      try {
        if (series) await api("PATCH", `/api/admin/series/${series.id}`, body);
        else {
          const created = await api<{ id: string }>("POST", "/api/admin/series", body);
          toast.success("Series created — add its first test");
          setOpen(false); reset(); router.push(`/admin/series/${created.id}`); return;
        }
        toast.success("Series updated");
        setOpen(false); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );

  return (
    <>
      {series ? <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Pencil />Edit</Button>
        : <Button onClick={() => setOpen(true)} disabled={examinations.length === 0}><Plus />New series</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={series ? "Edit test series" : "New test series"}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {!series && (
            <Field label="Examination"><Select {...register("examinationId", { required: true })}>{examinations.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></Field>
          )}
          <Field label="Title" error={errors.title?.message}><Input {...register("title", { required: "Enter a title", minLength: { value: 3, message: "At least 3 characters" } })} aria-invalid={!!errors.title} /></Field>
          <Field label="Description"><Textarea {...register("description")} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Difficulty"><Select {...register("difficulty")}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></Select></Field>
            <Field label="Access validity (days)" hint="Empty = lifetime"><Input type="number" min={1} {...register("validityDays")} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox {...register("isFree")} />Free series</label>
          {!isFree && (
            <Field label="Price (₹)" error={errors.priceRupees?.message}><Input type="number" step="1" min={1} {...register("priceRupees", { valueAsNumber: true, min: { value: 1, message: "Minimum ₹1" } })} /></Field>
          )}
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button></div>
        </form>
      </Modal>
    </>
  );
}

type TestForm = { title: string; durationMinutes: number; defaultMarks: number; defaultNegative: number; shuffleQuestions: boolean; shuffleOptions: boolean; isFreePreview: boolean; instructions: string };

export function TestDialog({ seriesId }: { seriesId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<TestForm>({
    defaultValues: { title: "", durationMinutes: 60, defaultMarks: 1, defaultNegative: 0.25, shuffleQuestions: true, shuffleOptions: true, isFreePreview: false, instructions: "" },
  });
  const submit = handleSubmit((v) =>
    start(async () => {
      try {
        const t = await api<{ id: string }>("POST", "/api/admin/tests", { seriesId, ...v, instructions: v.instructions || null });
        toast.success("Test created — add questions next");
        setOpen(false); reset(); router.push(`/admin/tests/${t.id}`);
      } catch (e) { toast.error(describeError(e)); }
    }),
  );
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus />New test</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="New test">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Title" error={errors.title?.message}><Input {...register("title", { required: "Enter a title", minLength: { value: 3, message: "At least 3 characters" } })} aria-invalid={!!errors.title} /></Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="Duration (min)" error={errors.durationMinutes?.message}><Input type="number" min={1} {...register("durationMinutes", { valueAsNumber: true, min: 1 })} /></Field>
            <Field label="Marks / question"><Input type="number" step="0.25" min={0.25} {...register("defaultMarks", { valueAsNumber: true })} /></Field>
            <Field label="Negative marks"><Input type="number" step="0.25" min={0} {...register("defaultNegative", { valueAsNumber: true })} /></Field>
          </div>
          <Field label="Instructions (shown before the test)"><Textarea {...register("instructions")} /></Field>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2"><Checkbox {...register("shuffleQuestions")} />Randomize questions</label>
            <label className="flex items-center gap-2"><Checkbox {...register("shuffleOptions")} />Randomize options</label>
            <label className="flex items-center gap-2"><Checkbox {...register("isFreePreview")} />Free preview</label>
          </div>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Creating…" : "Create test"}</Button></div>
        </form>
      </Modal>
    </>
  );
}

