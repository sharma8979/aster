import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { badRequest, conflict, notFound, page, AppError } from "@/lib/api/http";
import { getStorage } from "@/lib/storage";
import { MAX_UPLOAD_BYTES, MIME, detectKind, safeFileName, summarise, type LogLine, type StoredResult } from "@/lib/extraction";
import { contentHash, optionLabel, questionShapeErrors } from "@/lib/question-rules";
import type { ImportBody } from "@/lib/validation/document";
import { enqueueDocumentJob } from "@/server/queue";

type Actor = { id: string };

const jobSummary = { id: true, status: true, strategy: true, progress: true, totalPages: true, questionsFound: true, error: true, attempts: true, startedAt: true, finishedAt: true, createdAt: true } satisfies Prisma.DocumentProcessingJobSelect;

export async function uploadDocument(actor: Actor, file: File) {
  if (file.size === 0) throw badRequest("The file is empty");
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError(413, `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)`, "too_large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectKind(bytes, file.name);
  if (!kind) throw new AppError(415, "Unsupported file. Upload a PDF, Word (DOCX), Excel (XLSX), CSV or text (TXT) file (the extension must match the content).", "unsupported_type");

  const checksum = createHash("sha256").update(bytes).digest("hex");
  const duplicate = await prisma.document.findFirst({ where: { checksum }, select: { id: true, fileName: true }, orderBy: { createdAt: "asc" } });
  const key = `documents/${new Date().getUTCFullYear()}/${randomUUID()}.${kind.toLowerCase()}`;
  await getStorage().put(key, bytes, MIME[kind]);

  const { doc, job } = await prisma.$transaction(async (tx) => {
    const doc = await tx.document.create({ data: { uploadedById: actor.id, type: kind, fileName: safeFileName(file.name), mimeType: MIME[kind], sizeBytes: BigInt(bytes.byteLength), storageKey: key, checksum } });
    const job = await tx.documentProcessingJob.create({
      data: { documentId: doc.id, logs: [{ ts: new Date().toISOString(), level: "info", msg: "Uploaded and queued" }] satisfies LogLine[] as unknown as Prisma.InputJsonValue },
      select: jobSummary,
    });
    await audit(actor.id, "document.upload", "Document", doc.id, { type: kind, size: bytes.byteLength, duplicateOf: duplicate?.id ?? null }, tx);
    return { doc, job };
  });

  try {
    await enqueueDocumentJob(job.id, 1);
  } catch (e) {
    console.error("[queue] enqueue failed", e);
    await prisma.documentProcessingJob.update({ where: { id: job.id }, data: { status: "FAILED", error: "Could not reach the processing queue. Use Retry once it is back." } });
    throw new AppError(503, "The processing queue is unavailable. The file is saved - use Retry shortly.", "queue_unavailable");
  }
  return { id: doc.id, fileName: doc.fileName, type: doc.type, jobId: job.id, duplicateOf: duplicate ?? null };
}

export async function listDocuments(p: { page: number; pageSize: number }) {
  const [rows, total] = await Promise.all([
    prisma.document.findMany({
      orderBy: { createdAt: "desc" }, skip: (p.page - 1) * p.pageSize, take: p.pageSize,
      select: { id: true, fileName: true, type: true, sizeBytes: true, createdAt: true, uploadedBy: { select: { name: true, email: true } }, jobs: { orderBy: { createdAt: "desc" }, take: 1, select: { ...jobSummary, resultJson: true } }, _count: { select: { questions: true } } },
    }),
    prisma.document.count(),
  ]);
  const items = rows.map((d) => {
    const j = d.jobs[0] ?? null;
    const sum = j?.resultJson ? summarise(j.resultJson as unknown as StoredResult) : null;
    return { id: d.id, fileName: d.fileName, type: d.type, sizeBytes: Number(d.sizeBytes), createdAt: d.createdAt, uploadedBy: d.uploadedBy.name ?? d.uploadedBy.email, importedQuestions: d._count.questions, job: j && { ...omitResult(j), summary: sum } };
  });
  return page(items, total, p);
}

function omitResult<T extends { resultJson?: unknown }>(j: T) {
  const { resultJson: _r, ...rest } = j;
  void _r;
  return rest;
}

export async function getDocument(id: string) {
  const d = await prisma.document.findUnique({
    where: { id },
    select: { id: true, fileName: true, type: true, sizeBytes: true, createdAt: true, uploadedBy: { select: { name: true, email: true } }, jobs: { orderBy: { createdAt: "desc" }, take: 1, select: { ...jobSummary, logs: true, resultJson: true } } },
  });
  if (!d) throw notFound("Document");
  const j = d.jobs[0] ?? null;
  const result = (j?.resultJson as unknown as StoredResult | null) ?? null;
  return {
    id: d.id, fileName: d.fileName, type: d.type, sizeBytes: Number(d.sizeBytes), createdAt: d.createdAt, uploadedBy: d.uploadedBy.name ?? d.uploadedBy.email,
    job: j && { ...omitResult(j), logs: (j.logs as unknown as LogLine[]) ?? [], summary: result ? summarise(result) : null },
    result,
  };
}

export async function retryDocument(actor: Actor, id: string) {
  const job = await prisma.documentProcessingJob.findFirst({ where: { documentId: id }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, attempts: true } });
  if (!job) throw notFound("Document");
  if (job.status !== "FAILED") throw conflict("Only failed jobs can be retried");
  const claimed = await prisma.documentProcessingJob.updateMany({ where: { id: job.id, status: "FAILED" }, data: { status: "QUEUED", progress: 0, error: null, finishedAt: null } });
  if (claimed.count === 0) throw conflict("This job was already retried");
  await audit(actor.id, "document.retry", "Document", id);
  await enqueueDocumentJob(job.id, job.attempts + 1).catch(async (e) => {
    console.error("[queue] enqueue failed", e);
    await prisma.documentProcessingJob.update({ where: { id: job.id }, data: { status: "FAILED", error: "Could not reach the processing queue." } });
    throw new AppError(503, "The processing queue is unavailable. Try again shortly.", "queue_unavailable");
  });
  return { jobId: job.id, status: "QUEUED" as const };
}

export async function deleteDocument(actor: Actor, id: string) {
  const d = await prisma.document.findUnique({ where: { id }, select: { storageKey: true, fileName: true } });
  if (!d) throw notFound("Document");
  await prisma.$transaction(async (tx) => {
    await tx.document.delete({ where: { id } }); // jobs cascade; questions keep existing (sourceDocumentId -> null)
    await audit(actor.id, "document.delete", "Document", id, { fileName: d.fileName }, tx);
  });
  await getStorage().remove(d.storageKey).catch((e) => console.error("[storage] cleanup failed", e));
  return { ok: true };
}

/** Turn reviewed candidates into real questions. All-or-nothing validation, duplicates skipped. */
export async function importQuestions(actor: Actor, documentId: string, body: ImportBody) {
  return prisma.$transaction(async (tx) => {
    // Serialise concurrent imports of the same document (two admins reviewing at once).
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM document_processing_jobs WHERE "documentId" = ${documentId} AND status IN ('EXTRACTED','COMPLETED') ORDER BY "createdAt" DESC LIMIT 1 FOR UPDATE`;
    if (!locked[0]) throw conflict("This document has no extracted questions ready for review");
    const job = await tx.documentProcessingJob.findUniqueOrThrow({ where: { id: locked[0].id }, select: { id: true, resultJson: true } });
    const stored = job.resultJson as unknown as StoredResult;
    const known = new Set(stored.questions.map((q) => q.key));
    const open = (k: number) => known.has(k) && !(String(k) in stored.imported) && !stored.rejected.includes(k);

    const problems: Record<string, string[]> = {};
    const seen = new Set<number>();
    for (const it of body.items) {
      if (seen.has(it.key)) { problems[it.key] = ["Listed twice"]; continue; }
      seen.add(it.key);
      if (!open(it.key)) { problems[it.key] = ["Already imported, rejected or unknown"]; continue; }
      const errs = questionShapeErrors({ type: it.type, options: it.options });
      if (errs.length) problems[it.key] = errs;
    }
    for (const k of body.rejectKeys) if (!open(k) || seen.has(k)) problems[k] = [...(problems[k] ?? []), "Cannot reject: already handled or also being imported"];
    if (Object.keys(problems).length) throw badRequest("Some questions need attention", problems);

    const hashes = body.items.map((it) => contentHash(it.statement, it.options));
    const existing = await tx.question.findMany({ where: { contentHash: { in: hashes }, status: { not: "ARCHIVED" } }, select: { contentHash: true, id: true } });
    const taken = new Map(existing.map((e) => [e.contentHash, e.id]));

    const created: Record<string, string> = {};
    const skipped: { key: number; duplicateOf: string }[] = [];
    const order: string[] = []; // every question this import stands for, in the order submitted (new ones and exact duplicates already in the bank)
    for (const [i, it] of body.items.entries()) {
      const hash = hashes[i];
      const dup = taken.get(hash);
      if (dup) { skipped.push({ key: it.key, duplicateOf: dup }); order.push(dup); continue; }
      const src = stored.questions.find((q) => q.key === it.key)!;
      const q = await tx.question.create({
        data: {
          type: it.type, statement: it.statement, explanation: it.explanation ?? null, subject: it.subject ?? null, topic: it.topic ?? null,
          difficulty: it.difficulty, marks: it.marks, negativeMarks: it.negativeMarks, status: body.status, contentHash: hash,
          sourceDocumentId: documentId, sourceQuestionNo: src.number ?? null, sourcePage: src.page ?? null, confidence: src.confidence,
          extractionIssues: src.issues as unknown as Prisma.InputJsonValue, createdById: actor.id,
          options: { create: it.options.map((o, idx) => ({ label: optionLabel(idx), text: o.text, isCorrect: o.isCorrect, sortOrder: idx })) },
        },
        select: { id: true },
      });
      taken.set(hash, q.id); // also catches duplicates inside this batch
      created[it.key] = q.id;
      order.push(q.id);
    }

    const next: StoredResult = { ...stored, imported: { ...stored.imported, ...created }, rejected: [...stored.rejected, ...body.rejectKeys, ...skipped.map((s) => s.key)] };
    const s = summarise(next);
    await tx.documentProcessingJob.update({ where: { id: job.id }, data: { resultJson: next as unknown as Prisma.InputJsonValue, status: s.pending === 0 ? "COMPLETED" : "EXTRACTED" } });
    await audit(actor.id, "document.import", "Document", documentId, { imported: Object.keys(created).length, rejected: body.rejectKeys.length, skippedDuplicates: skipped.length, status: body.status }, tx);
    // Approved questions this import stands for: lets the test builder drop them straight into a test.
    const ids = [...new Set(order)];
    const rows = ids.length ? await tx.question.findMany({ where: { id: { in: ids }, status: "APPROVED" }, select: { id: true, statement: true, subject: true, topic: true, marks: true, negativeMarks: true, options: { orderBy: { sortOrder: "asc" }, select: { label: true, text: true, isCorrect: true } } } }) : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const placed = ids.flatMap((id) => { const r = byId.get(id); return r ? [{ ...r, marks: Number(r.marks), negativeMarks: Number(r.negativeMarks) }] : []; });
    return { imported: Object.keys(created).length, rejected: body.rejectKeys.length, skippedDuplicates: skipped, remaining: s.pending, completed: s.pending === 0, placed };
  });
}
