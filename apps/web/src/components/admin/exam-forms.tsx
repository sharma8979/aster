"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";
import { categoryCreate, examinationCreate } from "@/lib/validation/catalogue";

type CatIn = z.input<typeof categoryCreate>;
type CatOut = z.output<typeof categoryCreate>;
type ExIn = z.input<typeof examinationCreate>;
type ExOut = z.output<typeof examinationCreate>;

const STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;

export type CategoryRow = { id: string; name: string; description: string | null; sortOrder: number; status: (typeof STATUSES)[number] };
export type ExaminationRow = { id: string; categoryId: string; name: string; description: string | null; status: (typeof STATUSES)[number] };

export function CategoryDialog({ category }: { category?: CategoryRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<CatIn, unknown, CatOut>({
    resolver: zodResolver(categoryCreate),
    defaultValues: category ? { name: category.name, description: category.description ?? "", sortOrder: category.sortOrder, status: category.status } : { name: "", description: "", sortOrder: 0, status: "PUBLISHED" },
  });
  const submit = handleSubmit((v) =>
    start(async () => {
      try {
        await (category ? api("PATCH", `/api/admin/categories/${category.id}`, v) : api("POST", "/api/admin/categories", v));
        toast.success(category ? "Category updated" : "Category created");
        setOpen(false); if (!category) reset(); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );
  return (
    <>
      {category ? <Button variant="ghost" size="icon" aria-label={`Edit ${category.name}`} onClick={() => setOpen(true)}><Pencil /></Button>
        : <Button onClick={() => setOpen(true)}><Plus />New category</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={category ? "Edit category" : "New category"}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Name" error={errors.name?.message}><Input {...register("name")} aria-invalid={!!errors.name} /></Field>
          <Field label="Description" error={errors.description?.message}><Textarea {...register("description")} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Sort order" error={errors.sortOrder?.message}><Input type="number" {...register("sortOrder", { valueAsNumber: true })} /></Field>
            <Field label="Status"><Select {...register("status")}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          </div>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button></div>
        </form>
      </Modal>
    </>
  );
}

export function ExaminationDialog({ categories, examination }: { categories: { id: string; name: string }[]; examination?: ExaminationRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<ExIn, unknown, ExOut>({
    resolver: zodResolver(examinationCreate),
    defaultValues: examination ? { categoryId: examination.categoryId, name: examination.name, description: examination.description ?? "", status: examination.status } : { categoryId: categories[0]?.id ?? "", name: "", description: "", status: "PUBLISHED" },
  });
  const submit = handleSubmit((v) =>
    start(async () => {
      try {
        await (examination ? api("PATCH", `/api/admin/examinations/${examination.id}`, v) : api("POST", "/api/admin/examinations", v));
        toast.success(examination ? "Examination updated" : "Examination created");
        setOpen(false); if (!examination) reset(); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );
  return (
    <>
      {examination ? <Button variant="ghost" size="icon" aria-label={`Edit ${examination.name}`} onClick={() => setOpen(true)}><Pencil /></Button>
        : <Button onClick={() => setOpen(true)} disabled={categories.length === 0}><Plus />New examination</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={examination ? "Edit examination" : "New examination"}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Category" error={errors.categoryId?.message}><Select {...register("categoryId")}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Name" error={errors.name?.message}><Input {...register("name")} aria-invalid={!!errors.name} /></Field>
          <Field label="Description" error={errors.description?.message}><Textarea {...register("description")} /></Field>
          <Field label="Status"><Select {...register("status")}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button></div>
        </form>
      </Modal>
    </>
  );
}
