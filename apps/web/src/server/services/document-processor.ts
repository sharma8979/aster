import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getStorage } from "@/lib/storage";
import { extractorResponse, toStoredResult, type LogLine } from "@/lib/extraction";

/** Errors the extractor reports as the file's fault: retrying will not help. */
class PermanentError extends Error {}

const EXTRACT_TIMEOUT_MS = 180_000;

async function log(jobId: string, level: LogLine["level"], msg: string, extra: Prisma.DocumentProcessingJobUpdateInput = {}) {
  const row = await prisma.documentProcessingJob.findUnique({ where: { id: jobId }, select: { logs: true } });
  const logs = ((row?.logs as LogLine[] | null) ?? []).concat({ ts: new Date().toISOString(), level, msg }).slice(-200);
  await prisma.documentProcessingJob.update({ where: { id: jobId }, data: { ...extra, logs: logs as unknown as Prisma.InputJsonValue } });
}

async function callExtractor(fileName: string, mimeType: string, bytes: Uint8Array, strategy: string) {
  const base = process.env.EXTRACTOR_URL;
  const secret = process.env.EXTRACTOR_SHARED_SECRET;
  if (!base || !secret) throw new PermanentError("The extractor service is not configured (EXTRACTOR_URL / EXTRACTOR_SHARED_SECRET).");
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart], { type: mimeType }), fileName);
  form.append("strategy", strategy);
  const res = await fetch(`${base.replace(/\/$/, "")}/extract`, { method: "POST", headers: { "X-Shared-Secret": secret }, body: form, signal: AbortSignal.timeout(EXTRACT_TIMEOUT_MS) });
  if (res.ok) return extractorResponse.parse(await res.json());
  const detail = ((await res.json().catch(() => ({}))) as { detail?: string }).detail ?? `HTTP ${res.status}`;
  if ([400, 413, 415, 422].includes(res.status)) throw new PermanentError(detail);
  if (res.status === 401) throw new PermanentError("The extractor rejected our shared secret - check EXTRACTOR_SHARED_SECRET on both sides.");
  throw new Error(`Extractor error: ${detail}`);
}

/** Read a stored document again with the current extractor (used to repair questions imported by an older version). */
export async function extractStoredDocument(doc: { storageKey: string; fileName: string; mimeType: string }) {
  const bytes = await getStorage().get(doc.storageKey);
  return callExtractor(doc.fileName, doc.mimeType, bytes, "auto");
}

/**
 * Run one extraction. Safe to call repeatedly for the same job (BullMQ retries): it only
 * ever moves QUEUED/PROCESSING/FAILED -> PROCESSING -> EXTRACTED|FAILED, and never touches imported jobs.
 * Throws only for transient failures that should be retried.
 */
export async function processDocumentJob(jobId: string, opts: { attemptNo: number; maxAttempts: number }) {
  const job = await prisma.documentProcessingJob.findUnique({ where: { id: jobId }, include: { document: true } });
  if (!job) return;
  if (job.status === "EXTRACTED" || job.status === "COMPLETED") return; // duplicate delivery

  await log(jobId, "info", `Started (attempt ${opts.attemptNo}/${opts.maxAttempts})`, { status: "PROCESSING", startedAt: new Date(), progress: 10, error: null, attempts: { increment: 1 } });
  const t0 = Date.now();
  try {
    const bytes = await getStorage().get(job.document.storageKey);
    await log(jobId, "info", `Loaded ${bytes.byteLength} bytes from storage`, { progress: 30 });
    const out = await callExtractor(job.document.fileName, job.document.mimeType, bytes, job.strategy);
    if (out.questions.length === 0) {
      throw new PermanentError(out.warnings[0] ?? "No questions could be extracted from this file.");
    }
    const stored = toStoredResult(out);
    await log(jobId, "info", `Extracted ${out.questions.length} question(s) with ${out.strategy} in ${Date.now() - t0}ms`, {
      status: "EXTRACTED", progress: 100, finishedAt: new Date(), totalPages: out.totalPages ?? null, questionsFound: out.questions.length,
      resultJson: stored as unknown as Prisma.InputJsonValue,
    });
    for (const w of out.warnings) await log(jobId, "warn", w);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const permanent = e instanceof PermanentError;
    if (permanent || opts.attemptNo >= opts.maxAttempts) {
      await log(jobId, "error", message, { status: "FAILED", error: message.slice(0, 500), finishedAt: new Date() });
      return; // do not make BullMQ retry
    }
    await log(jobId, "warn", `Transient failure, will retry: ${message}`, { status: "QUEUED" });
    throw e;
  }
}
