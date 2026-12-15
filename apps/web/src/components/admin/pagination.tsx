import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Link-based pager that preserves other search params. */
export function Pagination({ page, totalPages, total, basePath, params }: { page: number; totalPages: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    sp.set("page", String(p));
    return `${basePath}?${sp.toString()}`;
  };
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span>{total} total · page {page} of {totalPages}</span>
      <div className="flex gap-2">
        <Button asChild variant="secondary" size="sm" className={page <= 1 ? "pointer-events-none opacity-50" : ""}><Link href={href(page - 1)} aria-disabled={page <= 1}>Previous</Link></Button>
        <Button asChild variant="secondary" size="sm" className={page >= totalPages ? "pointer-events-none opacity-50" : ""}><Link href={href(page + 1)} aria-disabled={page >= totalPages}>Next</Link></Button>
      </div>
    </div>
  );
}
