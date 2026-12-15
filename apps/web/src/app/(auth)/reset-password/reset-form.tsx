"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError, Label } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { api, describeError } from "@/lib/api/client";
import { passwordSchema } from "@/lib/validation/auth";

export function ResetForm({ token }: { token: string }) {
  const [pending, start] = useTransition();
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <Card><CardContent className="space-y-3 pt-6 text-sm">
        <p>This reset link is incomplete.</p>
        <Link href="/forgot-password" className="font-medium text-brand hover:underline">Request a new link</Link>
      </CardContent></Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Choose a new password</CardTitle>
        <p className="text-sm text-muted">You will be signed out everywhere and asked to sign in again.</p>
      </CardHeader>
      <CardContent>
        {done ? (
          <div className="space-y-3 text-sm">
            <p role="status">Your password has been changed.</p>
            <Link href="/login" className="font-medium text-brand hover:underline">Sign in</Link>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(undefined);
              const parsed = passwordSchema.safeParse(pw);
              if (!parsed.success) return setError(parsed.error.issues[0].message);
              if (pw !== confirm) return setError("Passwords do not match");
              start(async () => {
                try { await api("POST", "/api/auth/reset-password", { token, newPassword: pw }); setDone(true); } catch (err) { setError(describeError(err)); toast.error(describeError(err)); }
              });
            }}
          >
            <div className="space-y-1.5"><Label htmlFor="pw">New password</Label><PasswordInput id="pw" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="pw2">Confirm new password</Label><PasswordInput id="pw2" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
            <FieldError message={error} />
            <Button type="submit" className="w-full" disabled={pending}>{pending ? "Saving…" : "Change password"}</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
