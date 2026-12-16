"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FileUp, Loader2, UploadCloud } from "lucide-react";
import { ExtractionReview, type PlacedQuestion } from "@/components/admin/extraction-review";
import { ACCEPT } from "@/components/admin/document-upload";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { api, describeError } from "@/lib/api/client";
import { MAX_UPLOAD_BYTES, type StoredResult } from "@/lib/extraction";
import { cn } from "@/lib/utils";

type DocState = { id: string; fileName: string; job: { status: string; progress: number; error: string | null } | null; result: StoredResult | null };

/**
 * Upload a question paper (PDF, Word, Excel, CSV, text), let the extractor read it, review the questions,
 * and put the ones you keep straight into the test. Questions are never typed in one by one.
 */
export function ImportFromFile({ disabled, onPlaced }: { disabled?: boolean; onPlaced: (q: PlacedQuestion[]) => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [doc, setDoc] = useState<DocState | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async (id: string) => { setDoc(await api<DocState>("GET", `/api/admin/documents/${id}`)); }, []);

  // poll while the worker is reading the file
  const status = doc?.job?.status;
  const working = !!doc && (status === "QUEUED" || status === "PROCESSING" || !doc.job);
  useEffect(() => {
    if (!open || !doc || !working) return;
    const t = setInterval(() => { void load(doc.id).catch(() => undefined); }, 1500);
    return () => clearInterval(t);
  }, [open, doc, working, load]);

  const close = () => { setOpen(false); setDoc(null); };

  async function send(file: File) {
    if (file.size > MAX_UPLOAD_BYTES) return void toast.error(`${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/documents", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string; duplicateOf?: { fileName: string } | null };
      if (!res.ok || !data.id) return void toast.error(data.error ?? "Upload failed");
      if (data.duplicateOf) toast.info(`This file matches an earlier upload (${data.duplicateOf.fileName}). Questions already in the bank are reused, not duplicated.`);
      await load(data.id);
    } catch (e) { toast.error(describeError(e)); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  const result = doc?.result ?? null;
  const left = result ? result.questions.filter((q) => !(String(q.key) in result.imported) && !result.rejected.includes(q.key)) : [];

  return (
    <>
      <Button type="button" disabled={disabled} onClick={() => setOpen(true)}><FileUp />Import questions from a file</Button>
      <Modal open={open} onClose={close} title="Import questions from a file" wide>
        {!doc && (
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void send(f); }}
            className={cn("flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border bg-surface p-8 text-center", over && "border-brand-2 bg-brand/5")}
          >
            {busy ? <Loader2 className="size-8 animate-spin text-brand" /> : <UploadCloud className="size-8 text-brand" />}
            <p className="font-medium">{busy ? "Uploading…" : "Drop your question paper here"}</p>
            <p className="text-sm text-muted">PDF, Word, Excel, CSV or text · up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB</p>
            <Button type="button" disabled={busy} onClick={() => input.current?.click()}>Choose a file</Button>
            <input ref={input} type="file" accept={ACCEPT} className="sr-only" aria-label="Question paper file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); }} />
            <p className="mt-2 max-w-md text-xs text-muted">Numbered questions with (A) (B) (C) (D) options work best, and the answers can be marked inline or in an answer key at the end. For spreadsheets use columns: question, option A–D, correct answer.</p>
          </div>
        )}

        {doc && working && (
          <div className="flex flex-col items-center gap-2 py-10 text-center" role="status">
            <Loader2 className="size-8 animate-spin text-brand" />
            <p className="font-medium">Reading {doc.fileName}…</p>
            <p className="text-sm text-muted">{doc.job?.progress ? `${doc.job.progress}%` : "Queued"} · this usually takes a few seconds</p>
          </div>
        )}

        {doc && status === "FAILED" && (
          <div className="space-y-3 py-4">
            <p className="text-sm text-danger" role="alert">{doc.job?.error ?? "Could not read this file."}</p>
            <Button type="button" variant="secondary" onClick={() => setDoc(null)}>Try another file</Button>
          </div>
        )}

        {doc && !working && status !== "FAILED" && result && (
          left.length > 0 ? (
            <div>
              <p className="mb-3 text-sm text-muted">
                Found <b className="text-foreground">{result.questions.length}</b> question{result.questions.length === 1 ? "" : "s"} in <b className="text-foreground">{doc.fileName}</b>. Fix anything flagged, tick the ones to keep, and add them to the test.
              </p>
              {result.warnings.length > 0 && <p className="mb-3 rounded-md bg-warning/10 px-3 py-2 text-xs text-amber-800">{result.warnings.join(" · ")}</p>}
              <ExtractionReview
                documentId={doc.id}
                questions={left}
                forTest
                onImported={async (placed, remaining) => {
                  await onPlaced(placed);
                  if (remaining === 0) { toast.success("All questions from this file were handled"); close(); } else await load(doc.id);
                }}
              />
            </div>
          ) : (
            <div className="space-y-3 py-6 text-center">
              <p className="text-sm text-muted">{result.questions.length === 0 ? "No questions were found in this file." : "Everything in this file has been handled."}</p>
              <Button type="button" variant="secondary" onClick={() => setDoc(null)}>Upload another file</Button>
            </div>
          )
        )}
      </Modal>
    </>
  );
}
