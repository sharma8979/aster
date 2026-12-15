"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { loginSchema } from "@/lib/validation/auth";

export async function loginAction(input: unknown): Promise<{ error: string } | void> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid email or password" };
  try {
    // proxy.ts bounces authed users away from /login; role-based landing is handled by /dashboard -> /admin redirect
    await signIn("credentials", { ...parsed.data, redirectTo: "/dashboard" });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Invalid email or password" };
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
