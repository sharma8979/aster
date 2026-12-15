"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, describeError } from "@/lib/api/client";

/** Moves a test up/down in its series by renumbering every test (existing rows may all share sortOrder 0). */
export function TestOrderButtons({ ids, index }: { ids: string[]; index: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const move = (d: -1 | 1) =>
    start(async () => {
      const next = [...ids];
      const j = index + d;
      if (j < 0 || j >= next.length) return;
      [next[index], next[j]] = [next[j], next[index]];
      try {
        await Promise.all(next.map((id, k) => api("PATCH", `/api/admin/tests/${id}`, { sortOrder: k + 1 })));
        router.refresh();
      } catch (e) { toast.error(describeError(e)); }
    });
  return (
    <span className="inline-flex">
      <Button variant="ghost" size="icon" aria-label="Move test up" disabled={pending || index === 0} onClick={() => move(-1)}><ArrowUp /></Button>
      <Button variant="ghost" size="icon" aria-label="Move test down" disabled={pending || index === ids.length - 1} onClick={() => move(1)}><ArrowDown /></Button>
    </span>
  );
}
