import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { hasMinRole, type AppRole } from "@/lib/auth/rbac";

/** Data-access-layer guard: use at the top of every protected page/action. */
export async function requireRole(minimum: AppRole) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!hasMinRole(session.user.role, minimum)) redirect(session.user.role === "STUDENT" ? "/dashboard" : "/");
  return session.user;
}

/** For route handlers: returns the user or null (caller returns 401/403 JSON). */
export async function getApiUser(minimum: AppRole) {
  const session = await auth();
  if (!session?.user || !hasMinRole(session.user.role, minimum)) return null;
  return session.user;
}
