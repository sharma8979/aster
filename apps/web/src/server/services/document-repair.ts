import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { notFound } from "@/lib/api/http";
import { contentHash } from "@/lib/question-rules";
import { extractStoredDocument } from "@/server/services/document-processor";

type Actor = { id: string };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Re-read a document with the current extractor and fix the questions that were imported from it earlier:
 * answer text or explanations stuck inside an option, junk in the statement, missing explanations.
 * Options are updated in place (same ids), so tests and past attempts stay linked. The correct answer is
 * only changed for questions nobody has answered yet; otherwise it is reported and left alone. When the old
 * import has a different number of options (an option split in two, say), the option list is rebuilt, but
 * only for unanswered questions.
 */
export async function repairImportedQuestions(actor: Actor, documentId: string) {
  const doc = await prisma.document.findUnique({ where: { id: documentId }, select: { id: true, storageKey: true, fileName: true, mimeType: true } });
  if (!doc) throw notFound("Document");
  const fresh = (await extractStoredDocument(doc)).questions;
  const existing = await prisma.question.findMany({
    where: { sourceDocumentId: documentId },
    select: { id: true, statement: true, explanation: true, sourceQuestionNo: true, options: { orderBy: { sortOrder: "asc" }, select: { id: true, text: true, isCorrect: true } } },
  });

  const used = new Set<number>();
  const report = { checked: existing.length, fixed: 0, unchanged: 0, answerChanged: 0, answerKept: 0, notMatched: [] as string[] };
  for (const q of existing) {
    const old = norm(q.statement);
    // same question number, and the new (clean) statement is the old one or contained in it
    const idx = fresh.findIndex((c, i) => !used.has(i) && (q.sourceQuestionNo == null || c.number === q.sourceQuestionNo) && norm(c.statement).length > 0 && old.includes(norm(c.statement)));
    const c = idx >= 0 ? fresh[idx] : null;
    if (!c) { report.notMatched.push(q.sourceQuestionNo ?? q.id); continue; }
    const answered = async () => (await prisma.attemptResponse.count({ where: { testQuestion: { questionId: q.id } } })) > 0;
    // The old parser sometimes split one option into two (or merged several). Rebuilding the option list
    // is only safe while nobody has answered the question, because responses store option ids.
    const reshape = c.options.length !== q.options.length;
    if (reshape && (!c.options.some((o) => o.isCorrect) || (await answered()))) { report.notMatched.push(q.sourceQuestionNo ?? q.id); continue; }
    used.add(idx);

    const texts = c.options.map((o) => o.text);
    const newCorrect = c.options.map((o) => o.isCorrect);
    const hasAnswer = newCorrect.some(Boolean);
    const answerDiffers = reshape || (hasAnswer && newCorrect.some((v, i) => v !== q.options[i].isCorrect));
    const textDiffers = reshape || c.statement !== q.statement || texts.some((t, i) => t !== q.options[i].text) || (!!c.explanation && c.explanation !== q.explanation);
    if (!textDiffers && !answerDiffers) { report.unchanged++; continue; }

    const locked = !reshape && answerDiffers && (await answered());
    await prisma.$transaction(async (tx) => {
      if (reshape) {
        const extra = q.options.slice(c.options.length).map((o) => o.id);
        if (extra.length) await tx.questionOption.deleteMany({ where: { id: { in: extra } } });
      }
      for (const [i, o] of c.options.entries()) {
        const keep = q.options[i];
        if (keep) {
          await tx.questionOption.update({ where: { id: keep.id }, data: { label: o.label, sortOrder: i, text: texts[i], ...(answerDiffers && !locked && { isCorrect: newCorrect[i] }) } });
        } else {
          await tx.questionOption.create({ data: { questionId: q.id, label: o.label, sortOrder: i, text: o.text, isCorrect: o.isCorrect } });
        }
      }
      await tx.question.update({
        where: { id: q.id },
        data: {
          statement: c.statement, explanation: c.explanation ?? q.explanation, contentHash: contentHash(c.statement, texts.map((text) => ({ text }))),
          confidence: c.confidence, extractionIssues: c.issues as unknown as Prisma.InputJsonValue,
        },
      });
    });
    report.fixed++;
    if (answerDiffers) { if (locked) report.answerKept++; else report.answerChanged++; }
  }
  await audit(actor.id, "document.repair", "Document", documentId, { ...report, notMatched: report.notMatched.slice(0, 50) } as unknown as Prisma.InputJsonValue);
  return report;
}
