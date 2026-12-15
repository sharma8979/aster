import * as React from "react";
import { cn } from "@/lib/utils";
import { FieldError, Label } from "@/components/ui/input";

const control = "w-full rounded-lg border border-border bg-surface px-3 text-sm placeholder:text-muted transition-colors focus-visible:border-brand-2 disabled:opacity-50 aria-[invalid=true]:border-danger";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...p }, ref) => <select ref={ref} className={cn(control, "h-10", className)} {...p} />,
);
Select.displayName = "Select";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...p }, ref) => <textarea ref={ref} className={cn(control, "min-h-24 py-2", className)} {...p} />,
);
Textarea.displayName = "Textarea";

export const Checkbox = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...p }, ref) => <input ref={ref} type="checkbox" className={cn("size-4 rounded border-border accent-[var(--brand)]", className)} {...p} />,
);
Checkbox.displayName = "Checkbox";

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      <FieldError message={error} />
    </div>
  );
}
