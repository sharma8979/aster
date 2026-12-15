import { AppShell } from "@/components/layout/app-shell";
import { requireRole } from "@/lib/auth/guards";
import { logoutAction } from "@/server/auth-actions";
import { studentNav } from "@/components/layout/student-nav";


export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("STUDENT");
  return (
    <AppShell items={studentNav} title="Student" userLabel={user.email ?? ""} signOut={logoutAction}>
      {children}
    </AppShell>
  );
}
