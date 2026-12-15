"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";
import { passwordSchema } from "@/lib/validation/auth";

export function RoleSelect({ userId, role }: { userId: string; role: "STUDENT" | "ADMIN" | "SUPER_ADMIN" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Select aria-label="Role" className="h-8 w-36 text-xs" value={role} disabled={pending}
      onChange={(e) => start(async () => {
        try { await api("PATCH", `/api/admin/users/${userId}`, { role: e.target.value }); toast.success("Role updated"); router.refresh(); }
        catch (err) { toast.error(describeError(err)); }
      })}>
      <option value="STUDENT">Student</option><option value="ADMIN">Admin</option><option value="SUPER_ADMIN">Super admin</option>
    </Select>
  );
}

type StaffForm = { name: string; email: string; password: string; role: "ADMIN" | "SUPER_ADMIN" };

export function StaffDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<StaffForm>({ defaultValues: { name: "", email: "", password: "", role: "ADMIN" } });
  const submit = handleSubmit((v) =>
    start(async () => {
      try { await api("POST", "/api/admin/users", v); toast.success("Staff account created"); setOpen(false); reset(); router.refresh(); }
      catch (e) { toast.error(describeError(e)); }
    }),
  );
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus />Add staff</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Create administrator">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Full name" error={errors.name?.message}><Input {...register("name", { required: "Enter a name", minLength: { value: 2, message: "Too short" } })} /></Field>
          <Field label="Email" error={errors.email?.message}><Input type="email" {...register("email", { required: "Enter an email" })} /></Field>
          <Field label="Temporary password" hint="8+ characters with upper, lower case and a number." error={errors.password?.message}>
            <Input type="password" autoComplete="new-password" {...register("password", { validate: (v) => passwordSchema.safeParse(v).success || passwordSchema.safeParse(v).error?.issues[0].message })} />
          </Field>
          <Field label="Role"><Select {...register("role")}><option value="ADMIN">Admin</option><option value="SUPER_ADMIN">Super admin</option></Select></Field>
          <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending}>{pending ? "Creating…" : "Create"}</Button></div>
        </form>
      </Modal>
    </>
  );
}
