import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { requireRole } from "@/lib/auth/guards";
import { logoutAction } from "@/server/auth-actions";

const items: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: "LayoutDashboard" },
  { href: "/exams", label: "Browse exams", icon: "BookOpen" },
  { href: "/dashboard/purchases", label: "My purchases", icon: "ShoppingBag", soon: true },
  { href: "/dashboard/analytics", label: "Analytics", icon: "BarChart3", soon: true },
  { href: "/dashboard/settings", label: "Settings", icon: "Settings", soon: true },
];

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("STUDENT");
  return (
    <AppShell items={items} title="Student" userLabel={user.email ?? ""} signOut={logoutAction}>
      {children}
    </AppShell>
  );
}
