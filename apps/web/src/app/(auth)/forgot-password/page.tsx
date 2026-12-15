"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { api, describeError } from "@/lib/api/client";

export default function ForgotPasswordPage() {
  const [pending, start] = useTransition();
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState("");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Forgot your password?</CardTitle>
        <p className="text-sm text-muted">Enter your email and we will send you a reset link.</p>
      </CardHeader>
      <CardContent>
        {sent ? (
          <p role="status" className="rounded-lg bg-surface-2 p-3 text-sm">
            If an account exists for <b>{email}</b>, a reset link is on its way. It works for 1 hour.
          </p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                try { await api("POST", "/api/auth/forgot-password", { email }); setSent(true); } catch (err) { toast.error(describeError(err)); }
              });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <Button type="submit" className="w-full" disabled={pending || !email}>{pending ? "Sending…" : "Send reset link"}</Button>
          </form>
        )}
        <p className="mt-4 text-center text-sm text-muted">
          <Link href="/login" className="font-medium text-brand hover:underline">Back to sign in</Link>
        </p>
      </CardContent>
    </Card>
  );
}
