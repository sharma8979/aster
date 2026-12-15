"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, Textarea } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";
import { optionLabel, questionShapeErrors } from "@/lib/question-rules";

type QType = "SINGLE_MCQ" | "MULTI_MCQ" | "TRUE_FALSE";
type QStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "ARCHIVED";
type FormValues = {
  type: QType; statement: string; subject: string; topic: string; difficulty: "EASY" | "MEDIUM" | "HARD";
  marks: number; negativeMarks: number; explanation: string; status: QStatus;
  options: { text: string; isCorrect: boolean }[];
};
export type QuestionRow = {
  id: string; type: QType; statement: string; subject: string | null; topic: string | null; difficulty: "EASY" | "MEDIUM" | "HARD";
  marks: number; negativeMarks: number; explanation: string | null; status: QStatus; options: { text: string; isCorrect: boolean }[];
};

const blank = (n: number) => Array.from({ length: n }, () => ({ text: "", isCorrect: false }));

export function QuestionDialog({ question }: { question?: QuestionRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { register, control, handleSubmit, setValue, reset, formState: { errors } } = useForm<FormValues>({
    defaultValues: question
      ? { type: question.type, statement: question.statement, subject: question.subject ?? "", topic: question.topic ?? "", difficulty: question.difficulty, marks: question.marks, negativeMarks: question.negativeMarks, explanation: question.explanation ?? "", status: question.status, options: question.options }
      : { type: "SINGLE_MCQ", statement: "", subject: "", topic: "", difficulty: "MEDIUM", marks: 1, negativeMarks: 0, explanation: "", status: "APPROVED", options: blank(4) },
  });
  const { fields, append, remove } = useFieldArray({ control, name: "options" });
  const type = useWatch({ control, name: "type" });
  const options = useWatch({ control, name: "options" });

  const changeType = (t: QType) => {
    setValue("type", t);
    if (t === "TRUE_FALSE") setValue("options", [{ text: "True", isCorrect: true }, { text: "False", isCorrect: false }]);
    else if (type === "TRUE_FALSE") setValue("options", blank(4));
  };
  const markCorrect = (i: number, checked: boolean) => {
    options.forEach((_, j) => setValue(`options.${j}.isCorrect`, type === "MULTI_MCQ" ? (j === i ? checked : options[j].isCorrect) : j === i));
  };

  const submit = handleSubmit((v) =>
    start(async () => {
      const problems = questionShapeErrors({ type: v.type, options: v.options });
      if (problems.length) return void toast.error(problems.join("; "));
      const body = {
        type: v.type, statement: v.statement, subject: v.subject || null, topic: v.topic || null, difficulty: v.difficulty,
        marks: v.marks, negativeMarks: v.negativeMarks, explanation: v.explanation || null, status: v.status, options: v.options,
      };
      try {
        await (question ? api("PATCH", `/api/admin/questions/${question.id}`, body) : api("POST", "/api/admin/questions", body));
        toast.success(question ? "Question updated" : "Question created");
        setOpen(false); if (!question) reset(); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );

  return (
    <>
      {question ? <Button variant="ghost" size="icon" aria-label="Edit question" onClick={() => setOpen(true)}><Pencil /></Button>
        : <Button onClick={() => setOpen(true)}><Plus />New question</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={question ? "Edit question" : "New question"} wide>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Type"><Select value={type} onChange={(e) => changeType(e.target.value as QType)}><option value="SINGLE_MCQ">Single correct</option><option value="MULTI_MCQ">Multiple correct</option><option value="TRUE_FALSE">True / False</option></Select></Field>
            <Field label="Difficulty"><Select {...register("difficulty")}><option value="EASY">Easy</option><option value="MEDIUM">Medium</option><option value="HARD">Hard</option></Select></Field>
            <Field label="Marks"><Input type="number" step="0.25" min={0.25} {...register("marks", { valueAsNumber: true })} /></Field>
            <Field label="Negative marks"><Input type="number" step="0.25" min={0} {...register("negativeMarks", { valueAsNumber: true })} /></Field>
          </div>
          <Field label="Question (Markdown / $LaTeX$ supported)" error={errors.statement?.message}>
            <Textarea className="min-h-28" {...register("statement", { required: "Enter the question", minLength: { value: 3, message: "Too short" } })} aria-invalid={!!errors.statement} />
          </Field>
          <div className="grid grid-cols-2 gap-4"><Field label="Subject"><Input {...register("subject")} /></Field><Field label="Topic"><Input {...register("topic")} /></Field></div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Options <span className="font-normal text-muted">— tick the correct {type === "MULTI_MCQ" ? "answers" : "answer"}</span></legend>
            {fields.map((f, i) => (
              <div key={f.id} className="flex items-center gap-2">
                <span className="w-5 text-sm font-medium text-muted">{optionLabel(i)}</span>
                <input type={type === "MULTI_MCQ" ? "checkbox" : "radio"} name="correct" aria-label={`Option ${optionLabel(i)} is correct`} className="size-4 accent-[var(--brand)]"
                  checked={!!options[i]?.isCorrect} onChange={(e) => markCorrect(i, e.target.checked)} />
                <Input {...register(`options.${i}.text`, { required: true })} placeholder={`Option ${optionLabel(i)}`} disabled={type === "TRUE_FALSE"} />
                {type !== "TRUE_FALSE" && fields.length > 2 && <Button type="button" variant="ghost" size="icon" aria-label="Remove option" onClick={() => remove(i)}><Trash2 /></Button>}
              </div>
            ))}
            {type !== "TRUE_FALSE" && fields.length < 6 && <Button type="button" variant="secondary" size="sm" onClick={() => append({ text: "", isCorrect: false })}><Plus />Add option</Button>}
          </fieldset>

          <Field label="Explanation / solution"><Textarea {...register("explanation")} /></Field>
          <Field label="Status" hint="Only approved questions can be used in tests.">
            <Select {...register("status")} className="max-w-48">
              {(question ? ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"] : ["DRAFT", "PENDING_REVIEW", "APPROVED"]).map((s) => <option key={s}>{s}</option>)}
            </Select>
          </Field>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Saving…" : "Save question"}</Button></div>
        </form>
      </Modal>
    </>
  );
}

export { Checkbox };

