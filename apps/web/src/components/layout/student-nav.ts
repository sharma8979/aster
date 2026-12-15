import type { NavItem } from "@/components/layout/app-shell";

/** Student sidebar. Shared by the dashboard and by the public catalogue pages when a student is signed in. */
export const studentNav: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: "LayoutDashboard" },
  { href: "/exams", label: "Browse exams", icon: "BookOpen", also: ["/series"] },
  { href: "/pricing", label: "All-Access Pass", icon: "Tag" },
  { href: "/dashboard/purchases", label: "My purchases", icon: "ShoppingBag" },
  { href: "/dashboard/analytics", label: "Analytics", icon: "BarChart3" },
  { href: "/dashboard/settings", label: "Settings", icon: "Settings" },
];
