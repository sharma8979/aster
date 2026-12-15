"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form";
import { PasswordInput } from "@/components/ui/password-input";
import { api, describeError } from "@/lib/api/client";

export function EmailOtpToggle({ enabled, authenticatorOn, canEnable, reason }: { enabled: boolean; authenticatorOn: boolean; canEnable: boolean; reason?: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        We email a 6-digit code every time you sign in, and you enter it after your password. {authenticatorOn && "Your authenticator app is already on and is used instead, since it is stronger."}
      </p>
      <p className="text-sm">Status: <b className={enabled ? "text-success" : ""}>{enabled ? "On" : "Off"}</b></p>
      {!enabled && !canEnable && reason && <p className="text-sm text-warning">{reason}</p>}
      {asking ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              try {
                await api("PATCH", "/api/account/email-otp", { enabled: !enabled, password });
                toast.success(enabled ? "Email codes are off" : "Email codes are on");
                setAsking(false); setPassword(""); router.refresh();
              } catch (err) { toast.error(describeError(err)); }
            });
          }}
        >
          <Field label="Confirm your password"><PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <div className="flex gap-2">
            <Button variant={enabled ? "danger" : "default"} disabled={pending || !password}>{pending ? "Saving…" : enabled ? "Turn off" : "Turn on"}</Button>
            <Button type="button" variant="secondary" onClick={() => { setAsking(false); setPassword(""); }}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant={enabled ? "secondary" : "default"} size="sm" disabled={!enabled && !canEnable} onClick={() => setAsking(true)}>{enabled ? "Turn off email codes" : "Turn on email codes"}</Button>
      )}
    </div>
  );
}
