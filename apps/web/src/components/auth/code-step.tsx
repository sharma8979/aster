"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError, Input, Label } from "@/components/ui/input";
import { loginAction, resendCodeAction } from "@/server/auth-actions";

export type CodeStepInfo = { email: string; password: string; method: "totp" | "email"; signup?: boolean };

/** Second step of sign-in / sign-up: the authenticator code, or the 6-digit code we emailed. */
export function CodeStep({ info, onBack }: { info: CodeStepInfo; onBack: () => void }) {
  const [pending, start] = useTransition();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [cooldown, setCooldown] = useState(30);
  const email = info.method === "email";

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const title = info.signup ? "Verify your email" : "Enter your code";
  const lead = email
    ? <>We emailed a 6-digit code to <b>{info.email}</b>. It works for 10 minutes.</>
    : <>Open your authenticator app and enter the 6-digit code. Lost your phone? Use a recovery code.</>;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{title}</CardTitle>
        <p className="text-sm text-muted">{lead}</p>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            start(async () => {
              const res = await loginAction({ email: info.email, password: info.password, code });
              if (res?.error) { setError(res.error); toast.error(res.error); }
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="code">{email ? "6-digit code" : "Authentication code"}</Label>
            <Input id="code" autoFocus inputMode={email ? "numeric" : "text"} autoComplete="one-time-code" maxLength={email ? 7 : 32} placeholder={email ? "123456" : "123456 or recovery code"} value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={!!error} />
            <FieldError message={error} />
          </div>
          <Button type="submit" className="w-full" disabled={pending || code.trim().length < 6}>{pending ? "Verifying…" : info.signup ? "Verify and continue" : "Verify and sign in"}</Button>
        </form>
        <div className="mt-4 flex items-center justify-between text-sm">
          <button type="button" className="text-muted hover:underline" onClick={onBack}>Back</button>
          {email && (
            <button
              type="button"
              className="font-medium text-brand hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
              disabled={cooldown > 0}
              onClick={() => start(async () => { const r = await resendCodeAction({ email: info.email, password: info.password }); toast[r.sent ? "success" : "error"](r.sent ? "A new code is on its way" : "Please wait a little before asking again"); setCooldown(30); })}
            >
              {cooldown > 0 ? `Send a new code (${cooldown}s)` : "Send a new code"}
            </button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
