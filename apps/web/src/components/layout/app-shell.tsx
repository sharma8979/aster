"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, BookOpen, FileText, GraduationCap, Layers, LayoutDashboard, LogOut, PlusCircle, Receipt, Tag, Settings, ShoppingBag, Users, Library, ClipboardList, Globe, ScrollText } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = { Tag, FileText, PlusCircle, LayoutDashboard, BookOpen, ShoppingBag, BarChart3, Settings, Users, Layers, Receipt, Library, ClipboardList, Globe, ScrollText };

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; soon?: boolean; /** other path prefixes that should highlight this item */ also?: string[] };

export function AppShell({
  items, title, userLabel, signOut, children,
}: { items: NavItem[]; title: string; userLabel: string; signOut: () => Promise<void>; children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = (href: string, also: string[] = []) => (href === "/dashboard" || href === "/admin" ? pathname === href : [href, ...also].some((p) => pathname === p || pathname.startsWith(p + "/")));

  const nav = items.map((item) => {
    const Icon = ICONS[item.icon];
    const base = "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm whitespace-nowrap";
    if (item.soon) {
      return (
        <span key={item.label} className={cn(base, "cursor-not-allowed text-slate-500")} title="Coming in a later phase">
          <Icon className="size-4" />{item.label}<span className="ml-auto hidden rounded bg-white/5 px-1.5 text-[10px] uppercase lg:inline">Soon</span>
        </span>
      );
    }
    return (
      <Link key={item.label} href={item.href} aria-current={isActive(item.href, item.also) ? "page" : undefined}
        className={cn(base, "transition-colors", isActive(item.href, item.also) ? "bg-brand text-white" : "text-slate-300 hover:bg-white/10 hover:text-white")}>
        <Icon className="size-4" />{item.label}
      </Link>
    );
  });

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex items-center justify-between px-4 py-3 lg:px-5 lg:py-5">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="grid size-8 place-items-center rounded-lg bg-brand"><GraduationCap className="size-4" /></span>
            <span>TestMaster <span className="ml-1 text-xs font-normal text-slate-400">{title}</span></span>
          </Link>
          <form action={signOut} className="lg:hidden">
            <button aria-label="Sign out" className="rounded-lg p-2 text-slate-300 hover:bg-white/10"><LogOut className="size-4" /></button>
          </form>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:overflow-visible lg:pb-0">{nav}</nav>
        <div className="hidden border-t border-white/10 p-4 lg:block">
          <p className="truncate text-xs text-slate-400">{userLabel}</p>
          <form action={signOut}>
            <button className="mt-2 flex items-center gap-2 text-sm text-slate-300 hover:text-white"><LogOut className="size-4" />Sign out</button>
          </form>
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

