import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requireRole } from "@/lib/auth/guards";
import { logoutAction } from "@/server/auth-actions";

const items: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "LayoutDashboard" },
  { href: "/admin/exams", label: "Examinations", icon: "Library" },
  { href: "/admin/series", label: "Test series", icon: "Layers" },
  { href: "/admin/questions", label: "Question bank", icon: "ClipboardList" },
  { href: "/admin/documents", label: "Documents", icon: "BookOpen" },
  { href: "/admin/analytics", label: "Analytics", icon: "BarChart3" },
  { href: "/admin/users", label: "Users", icon: "Users" },
  { href: "/admin/payments", label: "Payments", icon: "Receipt" },
  { href: "/admin/audit", label: "Audit log", icon: "ScrollText" },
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

