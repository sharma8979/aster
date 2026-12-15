import Link from "next/link";
import { GraduationCap } from "lucide-react";

export function SiteFooter() {
  return (
    <footer className="mt-auto bg-navy text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <span className="flex items-center gap-2 font-semibold text-white">
            <span className="grid size-8 place-items-center rounded-lg bg-brand"><GraduationCap className="size-4" /></span>
            TestMaster
          </span>
          <p className="mt-3 max-w-sm text-sm">Realistic timed mock tests and analytics for competitive exam aspirants.</p>
        </div>
        <div className="text-sm">
          <p className="font-medium text-white">Explore</p>
          <ul className="mt-3 space-y-2">
            <li><Link href="/exams" className="hover:text-white">All exams</Link></li>
            <li><Link href="/#pricing" className="hover:text-white">Pricing</Link></li>
            <li><Link href="/#faq" className="hover:text-white">FAQ</Link></li>
          </ul>
        </div>
        <div className="text-sm">
          <p className="font-medium text-white">Account</p>
          <ul className="mt-3 space-y-2">
            <li><Link href="/login" className="hover:text-white">Sign in</Link></li>
            <li><Link href="/register" className="hover:text-white">Create account</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs text-slate-400">© {new Date().getFullYear()} TestMaster. All rights reserved.</div>
    </footer>
  );
}
