import Link from "next/link";
import { ArrowRight, BarChart3, GraduationCap, ShieldCheck, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const features = [
  { icon: Timer, title: "Server-timed exams", body: "A real exam clock that survives refreshes and flaky networks." },
  { icon: BarChart3, title: "Deep analytics", body: "Subject and topic breakdowns that tell you what to fix next." },
  { icon: ShieldCheck, title: "Verified content", body: "Every question is reviewed by an admin before it reaches you." },
];

export default function Home() {
  return (
    <>
      <header className="absolute inset-x-0 top-0 z-10">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6 text-white">
          <span className="flex items-center gap-2 font-semibold">
            <span className="grid size-8 place-items-center rounded-lg bg-brand"><GraduationCap className="size-4" /></span>
            TestMaster
          </span>
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" className="text-white hover:bg-white/10"><Link href="/login">Sign in</Link></Button>
            <Button asChild variant="light"><Link href="/register">Get started</Link></Button>
          </div>
        </div>
      </header>
      <main>
        <section className="bg-navy bg-[radial-gradient(70%_60%_at_50%_0%,rgba(99,102,241,0.45),transparent)] px-6 pb-24 pt-36 text-center text-white">
          <h1 className="mx-auto max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
            Crack your exam with mock tests that feel real
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-slate-300">
            Timed tests, instant solutions and analytics that show exactly where you lose marks.
          </p>
          <div className="mt-8 flex justify-center gap-3">
            <Button asChild size="lg"><Link href="/register">Start free <ArrowRight /></Link></Button>
          </div>
        </section>
        <section className="mx-auto grid max-w-6xl gap-4 px-6 py-16 sm:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <Card key={title} className="p-6 transition-shadow hover:shadow-lg">
              <Icon className="size-6 text-brand" />
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </Card>
          ))}
        </section>
      </main>
    </>
  );
}
