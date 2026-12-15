"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play, RotateCcw, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, describeError } from "@/lib/api/client";

/** Starts (or resumes) an attempt. The server decides access; this just calls the API. */
export function StartTestButton({ testId, allowed, resumeAttemptId, seriesSlug, label, size = "lg", retake = false }: {
  testId: string; allowed: boolean; resumeAttemptId?: string | null; seriesSlug?: string; label?: string; size?: "sm" | "md" | "lg"; retake?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);

  if (!allowed) {
    return <Button asChild size={size} variant="secondary"><Link href={seriesSlug ? `/series/${seriesSlug}` : "/exams"}><Lock />Unlock this series</Link></Button>;
  }
  const go = () => {
    if (busy) return;
    setBusy(true);
    start(async () => {
      try {
        const r = await api<{ attemptId: string; resumed: boolean }>("POST", `/api/tests/${testId}/attempts`);
        router.push(`/attempt/${r.attemptId}`);
      } catch (e) { toast.error(describeError(e)); setBusy(false); }
    });
  };
  const text = label ?? (resumeAttemptId ? "Resume test" : retake ? "Retake test" : "Start test");
  return <Button size={size} onClick={go} disabled={pending || busy}>{retake ? <RotateCcw /> : <Play />}{pending || busy ? "Starting…" : text}</Button>;
}
