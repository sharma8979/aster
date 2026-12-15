import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/guards";
import { logoutAction } from "@/server/auth-actions";

export const metadata = { title: "Admin" };

export default async function AdminHome() {
  const user = await requireRole("ADMIN");
  return (
    <main className="mx-auto max-w-5xl p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Admin console</h1>
        <form action={logoutAction}>
          <Button variant="secondary" size="sm"><LogOut /> Sign out</Button>
        </form>
      </div>
      <p className="mt-2 text-muted">Signed in as {user.email} ({user.role}). Management modules arrive in Phase 2–3.</p>
    </main>
  );
}
