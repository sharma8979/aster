import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-card)]", className)}
      {...props}
    />
  );
}
export const CardHeader = (p: React.HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn("flex flex-col gap-1 p-5 pb-2", p.className)} />
);
export const CardTitle = (p: React.HTMLAttributes<HTMLHeadingElement>) => (
  <h3 {...p} className={cn("text-base font-semibold tracking-tight", p.className)} />
);
export const CardContent = (p: React.HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn("p-5 pt-2", p.className)} />
);
