import type { AppRole } from "@/lib/auth/rbac";

export type UserChange = { role?: AppRole; status?: "ACTIVE" | "SUSPENDED" };
type Party = { id: string; role: AppRole };

/**
 * Who may change whom. Returns an error message, or null when allowed. Pure.
 *  - ADMIN: may only suspend/activate STUDENTs.
 *  - SUPER_ADMIN: may change anyone's role/status, except their own (prevents lock-out).
 */
export function userChangeError(actor: Party, target: Party, change: UserChange): string | null {
  if (actor.id === target.id && (change.role !== undefined || change.status !== undefined)) {
    return "You cannot change your own role or status";
  }
  if (actor.role === "SUPER_ADMIN") return null;
  if (actor.role !== "ADMIN") return "Insufficient permissions";
  if (target.role !== "STUDENT") return "Admins can only manage students";
  if (change.role !== undefined) return "Only a super admin can change roles";
  return null;
}
