"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";

/** A button that calls the REST API (optionally after a confirmation dialog) and refreshes the page. */
export function ActionButton({
  label, method, url, body, confirm, success, archivedMessage, variant = "secondary", size = "sm", className,
}: {
  label: string; method: "POST" | "PATCH" | "PUT" | "DELETE"; url: string; body?: unknown;
  confirm?: string; success?: string; archivedMessage?: string;
  variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      try {
        const r = await api(method, url, body);
        const archived = (r as { archived?: boolean } | null)?.archived === true;
        toast.success(archived && archivedMessage ? archivedMessage : (success ?? "Done"));
        setOpen(false);
        router.refresh();
      } catch (e) {
        toast.error(describeError(e));
        setOpen(false);
      }
    });

  return (
    <>
      <Button variant={variant} size={size} className={className} disabled={pending} onClick={() => (confirm ? setOpen(true) : run())}>
        {pending ? "Working…" : label}
      </Button>
      {confirm && (
        <Modal open={open} onClose={() => setOpen(false)} title="Please confirm">
          <p className="text-sm text-muted">{confirm}</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant={variant === "danger" ? "danger" : "default"} onClick={run} disabled={pending}>{pending ? "Working…" : label}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

