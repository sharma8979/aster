"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, describeError } from "@/lib/api/client";

export function ResendVerification() {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await api("POST", "/api/account/verify-email");
            toast.success("Verification email sent. Check your inbox.");
          } catch (e) { toast.error(describeError(e)); }
        })
      }
    >
      {pending ? "Sending…" : "Send verification email"}
    </Button>
  );
}
