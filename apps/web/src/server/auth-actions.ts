"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { loginPrecheck } from "@/server/services/two-factor";
import { loginSchema } from "@/lib/validation/auth";

export async function loginAction(input: unknown): Promise<{ error?: string; needsCode?: boolean; method?: "totp" | "email"; signup?: boolean } | void> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid email or password" };
  // Ask for the second factor before signing in (the password is verified first, so a code is only requested for a correct password).
  const pre = await loginPrecheck(parsed.data.email, parsed.data.password, { send: !parsed.data.code });
  if (!pre.ok) return { error: "Invalid email or password" };
  if (pre.needsCode && !parsed.data.code) return { needsCode: true, method: pre.method, signup: pre.signup };
  try {
    // proxy.ts bounces authed users away from /login; role-based landing is handled by /dashboard -> /admin redirect
    await signIn("credentials", { ...parsed.data, redirectTo: "/dashboard" });
  } catch (e) {
    if (e instanceof AuthError) return { error: pre.needsCode ? "That code is not right" : "Invalid email or password" };
    throw e; // redirect errors must propagate
  }
}

export async function logoutAction() {
  await signOut({ redirectTo: "/" });
}

/** After a password change every session is void: send the user to sign in again. */
export async function reauthAction() {
  await signOut({ redirectTo: "/login" });
}

/** "Send a new code" on the sign-in screen (needs the password again, so it cannot be used to mail-bomb strangers). */
export async function resendCodeAction(input: unknown): Promise<{ sent: boolean }> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { sent: false };
  const pre = await loginPrecheck(parsed.data.email, parsed.data.password, { send: true });
  return { sent: pre.ok && pre.method === "email" };
}
