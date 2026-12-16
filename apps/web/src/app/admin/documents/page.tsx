import Link from "next/link";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { DocumentUpload } from "@/components/admin/document-upload";
import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { documentListQuery } from "@/lib/validation/document";
import { listDocuments } from "@/server/services/documents";

export const metadata = { title: "Documents · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const TONE = { QUEUED: "neutral", PROCESSING: "brand", EXTRACTED: "warning", COMPLETED: "success", FAILED: "danger" } as const;
const LABEL = { QUEUED: "queued", PROCESSING: "processing", EXTRACTED: "ready for review", COMPLETED: "imported", FAILED: "failed" } as const;
const size = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default async function DocumentsPage({ searchParams }: PageProps<"/admin/documents">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const parsed = documentListQuery.safeParse({ page: one(sp.page), pageSize: 15 });
  const list = await listDocuments(parsed.success ? parsed.data : documentListQuery.parse({ pageSize: 15 }));
  const busy = list.items.some((d) => d.job && (d.job.status === "QUEUED" || d.job.status === "PROCESSING"));

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <AutoRefresh active={busy} />
      <PageHeader title="Documents" description="Upload question papers. Questions are extracted in the background and only enter the bank after you review them." />
      <DocumentUpload />
      <div className="mt-8">
        <Table>
          <thead><tr><Th>File</Th><Th>Type</Th><Th>Uploaded</Th><Th>Status</Th><Th>Questions</Th><Th className="text-right">Actions</Th></tr></thead>
          <tbody>
            {list.items.map((d) => {
              const j = d.job;
              return (
                <tr key={d.id}>
                  <Td><p className="font-medium">{d.fileName}</p><p className="text-xs text-muted">{size(d.sizeBytes)} · {d.uploadedBy}</p></Td>
                  <Td className="text-xs">{d.type}</Td>
                  <Td className="text-xs text-muted">{d.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</Td>
                  <Td>
                    {j ? <Badge tone={TONE[j.status]}>{LABEL[j.status]}{j.status === "PROCESSING" ? ` ${j.progress}%` : ""}</Badge> : "—"}
                    {j?.status === "FAILED" && j.error && <p className="mt-1 max-w-xs text-xs text-danger">{j.error}</p>}
                  </Td>
                  <Td className="text-xs">{j?.summary ? `${j.summary.imported} imported · ${j.summary.pending} to review${j.summary.flagged ? ` · ${j.summary.flagged} flagged` : ""}` : "—"}</Td>
                  <Td className="text-right"><Link href={`/admin/documents/${d.id}`} className="text-sm font-medium text-brand hover:underline">{j?.status === "EXTRACTED" ? "Review" : "Open"}</Link></Td>
                </tr>
              );
            })}
            {list.items.length === 0 && <tr><Td colSpan={6} className="py-8 text-center text-muted">No documents yet. Upload a PDF, Word, Excel, CSV or text file above.</Td></tr>}
          </tbody>
        </Table>
        <Pagination page={list.page} totalPages={list.totalPages} total={list.total} basePath="/admin/documents" params={{}} />
      </div>
    </main>
  );
}
