export type AppRole = "STUDENT" | "ADMIN" | "SUPER_ADMIN";

const RANK: Record<AppRole, number> = { STUDENT: 0, ADMIN: 1, SUPER_ADMIN: 2 };

/** True when `role` is at least `minimum` (SUPER_ADMIN ⊇ ADMIN ⊇ STUDENT for admin areas). */
export function hasMinRole(role: AppRole | undefined | null, minimum: AppRole): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[minimum];
}

export const isAdmin = (role?: AppRole | null) => hasMinRole(role, "ADMIN");
export const isStaff = isAdmin;
export const isSuperAdmin = (role?: AppRole | null) => hasMinRole(role, "SUPER_ADMIN");

/** Where a freshly signed-in user should land. */
export function homeFor(role?: AppRole | null): string {
  return isAdmin(role) ? "/admin" : "/dashboard";
}

/** Path-prefix access rules used by proxy.ts (optimistic) – real checks live in the data layer. */
export function requiredRoleForPath(pathname: string): AppRole | null {
  if (pathname === "/admin/payments" || pathname.startsWith("/admin/payments/")) return "SUPER_ADMIN";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "ADMIN";
  if (["/dashboard", "/attempt", "/tests", "/receipts"].some((p) => pathname === p || pathname.startsWith(p + "/"))) return "STUDENT";
  return null;
}

