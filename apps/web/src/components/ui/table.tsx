import { cn } from "@/lib/utils";

export const Table = (p: React.HTMLAttributes<HTMLTableElement>) => (
  <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]">
    <table {...p} className={cn("w-full text-left text-sm", p.className)} />
  </div>
);
export const Th = (p: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th {...p} className={cn("border-b border-border bg-surface-2 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-muted", p.className)} />
);
export const Td = (p: React.TdHTMLAttributes<HTMLTableCellElement>) => (
  <td {...p} className={cn("border-b border-border px-4 py-3 align-middle last:border-b-0", p.className)} />
);
