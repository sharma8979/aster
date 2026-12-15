import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { auth } from "@/auth";
import { Button } from "@/components/ui/button";
import { homeFor } from "@/lib/auth/rbac";

export async function SiteHeader({ dark = false }: { dark?: boolean }) {
  const session = await auth();
  const tone = dark ? "text-white" : "text-foreground";
  return (
    <header className={dark ? "absolute inset-x-0 top-0 z-10" : "border-b border-border bg-surface/80 backdrop-blur"}>
      <div className={`mx-auto flex h-16 max-w-6xl items-center justify-between px-6 ${tone}`}>
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="grid size-8 place-items-center rounded-lg bg-brand text-white"><GraduationCap className="size-4" /></span>
          TestMaster
        </Link>
        <nav className="hidden items-center gap-6 text-sm sm:flex">
          <Link href="/exams" className="opacity-80 hover:opacity-100">Exams</Link>
          <Link href="/#pricing" className="opacity-80 hover:opacity-100">Pricing</Link>
          <Link href="/#faq" className="opacity-80 hover:opacity-100">FAQ</Link>
        </nav>
        <div className="flex items-center gap-2">
          {session?.user ? (
            <Button asChild variant={dark ? "light" : "default"}><Link href={homeFor(session.user.role)}>Dashboard</Link></Button>
          ) : (
            <>
              <Button asChild variant="ghost" className={dark ? "text-white hover:bg-white/10" : ""}><Link href="/login">Sign in</Link></Button>
              <Button asChild variant={dark ? "light" : "default"}><Link href="/register">Get started</Link></Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
