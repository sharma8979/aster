"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { PasswordInput } from "@/components/ui/password-input";
import { api, describeError } from "@/lib/api/client";

type Mode = "idle" | "password" | "scan" | "codes" | "manage-off" | "manage-regen";

export function TwoFactorPanel({ enabled, recoveryLeft, hasPassword }: { enabled: boolean; recoveryLeft: number; hasPassword: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [pending, start] = useTransition();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string }>();
  const [codes, setCodes] = useState<string[]>([]);

  const reset = () => { setMode("idle"); setPassword(""); setCode(""); setSetup(undefined); };
  const run = (fn: () => Promise<void>) => start(async () => { try { await fn(); } catch (e) { toast.error(describeError(e)); } });

  if (!hasPassword) return <p className="text-sm text-muted">Two-factor needs a password-based account.</p>;

  if (mode === "codes") {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium">Save your recovery codes</p>
        <p className="text-sm text-muted">Each code works once if you lose your phone. They are shown only now. Store them somewhere safe (a password manager or a printout).</p>
        <ul className="grid grid-cols-2 gap-2 rounded-lg bg-surface-2 p-3 font-mono text-sm" data-testid="recovery-codes">
          {codes.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => { void navigator.clipboard?.writeText(codes.join("\n")); toast.success("Copied"); }}>Copy</Button>
          <Button type="button" size="sm" onClick={() => { reset(); router.refresh(); }}>I have saved them</Button>
        </div>
      </div>
    );
  }

  if (!enabled && mode === "idle") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted">Add a second step at sign-in: a 6-digit code from an authenticator app such as Google Authenticator, Microsoft Authenticator, Authy or 1Password.</p>
        <Button type="button" onClick={() => setMode("password")}>Turn on two-factor</Button>
      </div>
    );
  }

  if (!enabled && mode === "password") {
    return (
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { setSetup(await api("POST", "/api/account/2fa/setup", { password })); setPassword(""); setMode("scan"); }); }}>
        <Field label="Confirm your password to continue"><PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <div className="flex gap-2"><Button disabled={pending || !password}>{pending ? "Checking…" : "Continue"}</Button><Button type="button" variant="secondary" onClick={reset}>Cancel</Button></div>
      </form>
    );
  }

  if (!enabled && mode === "scan" && setup) {
    return (
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/account/2fa/enable", { code }); setCodes(r.recoveryCodes); setMode("codes"); toast.success("Two-factor is on"); }); }}>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>In your authenticator app choose <b>Add account</b> → <b>Enter a setup key</b> (on a phone, you can also <a className="text-brand underline" href={setup.otpauthUri}>open this link</a>).</li>
          <li>Enter this key: <code className="select-all break-all rounded bg-surface-2 px-2 py-1 font-mono" data-testid="2fa-secret">{setup.secret}</code></li>
          <li>Type the 6-digit code the app shows:</li>
        </ol>
        <Input inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} className="max-w-40" />
        <div className="flex gap-2"><Button disabled={pending || code.replace(/\s/g, "").length < 6}>{pending ? "Verifying…" : "Verify and turn on"}</Button><Button type="button" variant="secondary" onClick={reset}>Cancel</Button></div>
      </form>
    );
  }

  // enabled
  if (mode === "manage-off" || mode === "manage-regen") {
    const off = mode === "manage-off";
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (off) { await api("POST", "/api/account/2fa/disable", { password, code }); toast.success("Two-factor is off"); reset(); router.refresh(); }
            else { const r = await api<{ recoveryCodes: string[] }>("POST", "/api/account/2fa/recovery", { password, code }); setCodes(r.recoveryCodes); setMode("codes"); }
          });
        }}
      >
        <p className="text-sm text-muted">{off ? "Turning two-factor off makes your account less safe." : "New codes replace all your old ones."} Confirm with your password and a current code.</p>
        <Field label="Password"><PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Authenticator or recovery code"><Input autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <div className="flex gap-2"><Button variant={off ? "danger" : "default"} disabled={pending || !password || !code}>{pending ? "Working…" : off ? "Turn off" : "Get new codes"}</Button><Button type="button" variant="secondary" onClick={reset}>Cancel</Button></div>
      </form>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm">Two-factor is <b className="text-success">on</b>. {recoveryLeft} recovery code{recoveryLeft === 1 ? "" : "s"} left{recoveryLeft <= 2 ? " - get new ones soon" : ""}.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => setMode("manage-regen")}>New recovery codes</Button>
        <Button type="button" variant="danger" size="sm" onClick={() => setMode("manage-off")}>Turn off</Button>
      </div>
    </div>
  );
}
