import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/guards";
import { isAdmin } from "@/lib/auth/rbac";
import { logoutAction } from "@/server/auth-actions";

export const metadata = { title: "Dashboard" };

export default async function StudentDashboard() {
  const user = await requireRole("STUDENT");
  if (isAdmin(user.role)) redirect("/admin");
  return (
    <main className="mx-auto max-w-5xl p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Hi, {user.name ?? "there"} 👋</h1>
        <form action={logoutAction}>
          <Button variant="secondary" size="sm"><LogOut /> Sign out</Button>
        </form>
      </div>
      <p className="mt-2 text-muted">Your analytics, purchased series and test history will appear here (Phases 2–7).</p>
    </main>
  );
}
