"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, UploadCloud } from "lucide-react";
import { MAX_UPLOAD_BYTES } from "@/lib/extraction";
import { cn } from "@/lib/utils";

export const ACCEPT = ".pdf,.csv,.xlsx,.docx,.txt,.md";

export function DocumentUpload() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  async function send(files: FileList | File[]) {
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        if (file.size > MAX_UPLOAD_BYTES) { toast.error(`${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`); continue; }
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/admin/documents", { method: "POST", body: fd });
        const data = (await res.json().catch(() => ({}))) as { error?: string; duplicateOf?: { fileName: string } | null };
        if (!res.ok) { toast.error(`${file.name}: ${data.error ?? "Upload failed"}`); continue; }
        toast.success(`${file.name} uploaded - extraction started`);
        if (data.duplicateOf) toast.info(`Heads up: identical to an earlier upload (${data.duplicateOf.fileName}). Duplicate questions are skipped on import.`);
      }
      router.refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void send(e.dataTransfer.files); }}
      className={cn("flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border bg-surface p-8 text-center transition-colors", over && "border-brand-2 bg-brand/5")}
    >
      {busy ? <Loader2 className="size-8 animate-spin text-brand" /> : <UploadCloud className="size-8 text-brand" />}
      <p className="font-medium">{busy ? "Uploading…" : "Drop question papers here"}</p>
      <p className="text-sm text-muted">PDF, Word, Excel, CSV or text · up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB each</p>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="mt-1 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        Choose files
      </button>
      <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Upload documents" onChange={(e) => e.target.files?.length && void send(e.target.files)} />
    </div>
  );
}
