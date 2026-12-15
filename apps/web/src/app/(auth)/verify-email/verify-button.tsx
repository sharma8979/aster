"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, describeError } from "@/lib/api/client";

// The token is only used when the user clicks: mail scanners that open links must not consume it.
export function VerifyButton({ token }: { token: string }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<{ ok: boolean; msg: string }>();
  return (
    <Card>
      <CardHeader><CardTitle className="text-xl">Verify your email</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {state ? (
          <p role="status" className={state.ok ? "" : "text-danger"}>{state.msg}</p>
        ) : token ? (
          <Button
            className="w-full"
            disabled={pending}
            onClick={() => start(async () => {
              try { await api("POST", "/api/auth/verify-email", { token }); setState({ ok: true, msg: "Your email is verified. Thank you!" }); }
              catch (e) { setState({ ok: false, msg: describeError(e) }); }
            })}
          >
            {pending ? "Verifying…" : "Confirm my email"}
          </Button>
        ) : (
          <p>This verification link is incomplete.</p>
        )}
        <Link href="/dashboard" className="block text-center font-medium text-brand hover:underline">Go to dashboard</Link>
      </CardContent>
    </Card>
  );
}
