import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requireRole } from "@/lib/auth/guards";
import { logoutAction } from "@/server/auth-actions";

const items: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "LayoutDashboard" },
  { href: "/admin/exams", label: "Examinations", icon: "Library", soon: true },
  { href: "/admin/series", label: "Test series", icon: "Layers", soon: true },
  { href: "/admin/questions", label: "Question bank", icon: "ClipboardList", soon: true },
  { href: "/admin/documents", label: "Documents", icon: "BookOpen", soon: true },
  { href: "/admin/users", label: "Users", icon: "Users", soon: true },
  { href: "/admin/payments", label: "Payments", icon: "Receipt", soon: true },
  { href: "/", label: "View site", icon: "Globe" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("ADMIN");
  return (
    <AppShell items={items} title="Admin" userLabel={`${user.email} · ${user.role}`} signOut={logoutAction}>
      {children}
    </AppShell>
  );
}
