import Link from "next/link";
import { GraduationCap } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-[radial-gradient(60%_50%_at_50%_0%,rgba(99,102,241,0.15),transparent)] px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-6 flex items-center justify-center gap-2 font-semibold">
          <span className="grid size-9 place-items-center rounded-lg bg-brand text-white">
            <GraduationCap className="size-5" />
          </span>
          TestMaster
        </Link>
        {children}
      </div>
    </main>
  );
}
