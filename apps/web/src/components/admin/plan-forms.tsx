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

export type PlanRow = {
  id: string; name: string; description: string | null; pricePaise: number; durationDays: number | null;
  features: string[]; highlight: boolean; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; sortOrder: number;
};
type PlanForm = { name: string; description: string; priceRupees: number; duration: string; customDays: string; features: string; highlight: boolean; status: PlanRow["status"]; sortOrder: number };

const PRESETS = [["30", "1 month (30 days)"], ["90", "3 months (90 days)"], ["180", "6 months (180 days)"], ["365", "1 year (365 days)"], ["lifetime", "Lifetime"], ["custom", "Custom number of days…"]] as const;

export function PlanDialog({ plan }: { plan?: PlanRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const presetFor = (d: number | null) => (d === null ? "lifetime" : PRESETS.some(([v]) => v === String(d)) ? String(d) : "custom");
  const { register, handleSubmit, control, reset, formState: { errors } } = useForm<PlanForm>({
    defaultValues: plan
      ? { name: plan.name, description: plan.description ?? "", priceRupees: plan.pricePaise / 100, duration: presetFor(plan.durationDays), customDays: plan.durationDays?.toString() ?? "", features: plan.features.join("\n"), highlight: plan.highlight, status: plan.status, sortOrder: plan.sortOrder }
      : { name: "", description: "", priceRupees: 999, duration: "365", customDays: "", features: "", highlight: false, status: "PUBLISHED", sortOrder: 0 },
  });
  const duration = useWatch({ control, name: "duration" });

  const submit = handleSubmit((v) =>
    start(async () => {
      const days = v.duration === "lifetime" ? null : Number(v.duration === "custom" ? v.customDays : v.duration);
      if (days !== null && !(days >= 1)) return void toast.error("Enter the number of days the pass lasts");
      const body = {
        name: v.name.trim(), description: v.description.trim() || null, pricePaise: Math.round(Number(v.priceRupees) * 100), durationDays: days,
        features: v.features.split("\n").map((x) => x.trim()).filter(Boolean), highlight: v.highlight, status: v.status, sortOrder: Number(v.sortOrder) || 0,
      };
      try {
        await (plan ? api("PATCH", `/api/admin/plans/${plan.id}`, body) : api("POST", "/api/admin/plans", body));
        toast.success(plan ? "Pass updated" : "Pass created");
        setOpen(false); if (!plan) reset(); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );

  return (
    <>
      {plan ? <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Pencil />Edit</Button> : <Button onClick={() => setOpen(true)}><Plus />New pass</Button>}
      <Modal open={open} onClose={() => setOpen(false)} title={plan ? "Edit pass" : "New All-Access Pass"}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Name" error={errors.name?.message} hint="Shown to students, e.g. “Yearly Pass”."><Input {...register("name", { required: "Enter a name", minLength: { value: 2, message: "At least 2 characters" } })} aria-invalid={!!errors.name} /></Field>
          <Field label="Short description (optional)"><Textarea className="min-h-16" {...register("description")} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Price (₹)" error={errors.priceRupees?.message}><Input type="number" min={1} step="1" {...register("priceRupees", { valueAsNumber: true, min: { value: 1, message: "Minimum ₹1" } })} /></Field>
            <Field label="Access lasts"><Select {...register("duration")}>{PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          </div>
          {duration === "custom" && <Field label="Number of days"><Input type="number" min={1} max={3650} {...register("customDays")} /></Field>}
          <Field label="Extra bullet points (one per line, optional)" hint="Shown under the price, after “Every published test series”."><Textarea className="min-h-20" {...register("features")} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Status" hint="Only published passes can be bought."><Select {...register("status")}><option value="PUBLISHED">Published</option><option value="DRAFT">Draft</option><option value="ARCHIVED">Archived</option></Select></Field>
            <Field label="Display order" hint="Lower numbers first"><Input type="number" min={0} {...register("sortOrder", { valueAsNumber: true })} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox {...register("highlight")} />Mark as “Most popular”</label>
          <p className="text-xs text-muted">Changing the price or duration only affects new purchases; passes already sold keep what the student paid for.</p>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button></div>
        </form>
      </Modal>
    </>
  );
}
