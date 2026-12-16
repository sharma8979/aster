import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { ExtractionReview } from "@/components/admin/extraction-review";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/guards";
import { AppError } from "@/lib/api/http";
import { getDocument } from "@/server/services/documents";

export const metadata = { title: "Review document · Admin" };

export default async function DocumentReviewPage({ params }: PageProps<"/admin/documents/[id]">) {
  await requireRole("ADMIN");
  const { id } = await params;
  const doc = await getDocument(id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const job = doc.job;
  const running = job?.status === "QUEUED" || job?.status === "PROCESSING";
  const result = doc.result;
  const open = result ? result.questions.filter((q) => !(String(q.key) in result.imported) && !result.rejected.includes(q.key)) : [];

  return (
    <main className="mx-auto max-w-5xl p-6 lg:p-10">
      <AutoRefresh active={running} />
      <Link href="/admin/documents" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" />All documents</Link>
      <PageHeader
        title={doc.fileName}
        description={`${doc.type} · uploaded by ${doc.uploadedBy}${job?.strategy ? ` · strategy ${job.strategy}` : ""}${job?.totalPages ? ` · ${job.totalPages} page(s)` : ""}`}
        actions={<>
          {job?.summary && job.summary.imported > 0 && <ActionButton label="Re-read file and fix imported questions" method="POST" url={`/api/admin/documents/${doc.id}/repair`} confirm="Read this file again with the latest extractor and clean up the questions already imported from it (answers or explanations stuck in options, junk text). Questions stay in their tests; answers already used in attempts are not changed." success="Imported questions refreshed from the file" />}
          {job?.status === "FAILED" && <ActionButton label="Retry" method="POST" url={`/api/admin/documents/${doc.id}/retry`} variant="default" success="Re-queued" />}
          <ActionButton label="Delete file" method="DELETE" url={`/api/admin/documents/${doc.id}`} variant="danger" confirm="Delete this document and its extraction? Questions already imported are kept." success="Document deleted" />
        </>}
      />

      {job && (
        <Card className="mb-6 flex flex-wrap items-center gap-3 p-4 text-sm">
          <Badge tone={job.status === "FAILED" ? "danger" : job.status === "COMPLETED" ? "success" : job.status === "EXTRACTED" ? "warning" : "brand"}>{job.status.toLowerCase()}</Badge>
          {running && <span className="text-muted">Processing… {job.progress}%</span>}
          {job.status === "FAILED" && <span className="text-danger">{job.error}</span>}
          {job.summary && <span className="text-muted">{job.summary.total} found · {job.summary.imported} imported · {job.summary.rejected} rejected · {job.summary.pending} to review</span>}
        </Card>
      )}

      {result && result.warnings.length > 0 && (
        <Card className="mb-6 border-warning/40 bg-warning/5 p-4 text-sm">
          <p className="font-medium">Extractor notes</p>
          <ul className="mt-1 list-disc pl-5 text-muted">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </Card>
      )}

      {result && open.length > 0 && <ExtractionReview documentId={doc.id} questions={open} />}
      {job?.status === "COMPLETED" && <Card className="p-6 text-center text-muted">Everything from this document has been reviewed. Imported questions are in the <Link className="text-brand underline" href="/admin/questions">question bank</Link>.</Card>}

      {job && job.logs.length > 0 && (
        <details className="mt-8 text-sm">
          <summary className="cursor-pointer text-muted">Processing log</summary>
          <ol className="mt-2 space-y-1 font-mono text-xs">
            {job.logs.map((l, i) => <li key={i} className={l.level === "error" ? "text-danger" : l.level === "warn" ? "text-amber-700" : "text-muted"}>{l.ts.slice(11, 19)} {l.msg}</li>)}
          </ol>
        </details>
      )}
    </main>
  );
}
