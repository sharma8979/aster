"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { reauthAction } from "@/server/auth-actions";
import { PasswordInput } from "@/components/ui/password-input";
import { api, describeError } from "@/lib/api/client";
import { passwordChange, profileUpdate } from "@/lib/validation/account";
import { z } from "zod";

type ProfileIn = z.input<typeof profileUpdate>;
type PwForm = { currentPassword: string; newPassword: string; confirm: string };

export function ProfileForm({ name, phone }: { name: string; phone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { register, handleSubmit, reset, formState: { errors, isDirty } } = useForm<ProfileIn>({ resolver: zodResolver(profileUpdate), defaultValues: { name, phone } });
  const submit = handleSubmit((v) =>
    start(async () => {
      try {
        await api("PATCH", "/api/account/profile", v);
        toast.success("Profile saved");
        reset(v); router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Full name" error={errors.name?.message}><Input autoComplete="name" aria-invalid={!!errors.name} {...register("name")} /></Field>
      <Field label="Phone (optional)" error={errors.phone?.message}><Input type="tel" autoComplete="tel" aria-invalid={!!errors.phone} {...register("phone")} /></Field>
      <Button disabled={pending || !isDirty}>{pending ? "Saving…" : "Save profile"}</Button>
    </form>
  );
}

export function PasswordForm() {
  const [pending, start] = useTransition();
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<PwForm>();
  const submit = handleSubmit((v) =>
    start(async () => {
      if (v.newPassword !== v.confirm) return setError("confirm", { message: "Passwords do not match" });
      const parsed = passwordChange.safeParse({ currentPassword: v.currentPassword, newPassword: v.newPassword });
      if (!parsed.success) {
        const i = parsed.error.issues[0];
        return setError(i.path[0] === "currentPassword" ? "currentPassword" : "newPassword", { message: i.message });
      }
      try {
        await api("POST", "/api/account/password", parsed.data);
        toast.success("Password changed. Please sign in again.");
        await reauthAction();
        reset();
      } catch (e) { toast.error(describeError(e)); }
    }),
  );
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Current password" error={errors.currentPassword?.message}><PasswordInput autoComplete="current-password" aria-invalid={!!errors.currentPassword} {...register("currentPassword")} /></Field>
      <Field label="New password" error={errors.newPassword?.message} hint="8+ characters with upper and lower case letters and a number."><PasswordInput autoComplete="new-password" aria-invalid={!!errors.newPassword} {...register("newPassword")} /></Field>
      <Field label="Confirm new password" error={errors.confirm?.message}><PasswordInput autoComplete="new-password" aria-invalid={!!errors.confirm} {...register("confirm")} /></Field>
      <Button disabled={pending}>{pending ? "Changing…" : "Change password"}</Button>
    </form>
  );
}

export function SectionCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="p-6">
      <h2 className="font-semibold">{title}</h2>
      {description && <p className="mt-0.5 mb-4 text-sm text-muted">{description}</p>}
      <div className={description ? "" : "mt-4"}>{children}</div>
    </Card>
  );
}
