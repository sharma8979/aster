import Link from "next/link";
import { FileUp } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { PageHeader } from "@/components/admin/page-header";
import { Pagination } from "@/components/admin/pagination";
import { QuestionDialog, type QuestionRow } from "@/components/admin/question-form";
import { StatusBadge } from "@/components/admin/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { requireRole } from "@/lib/auth/guards";
import { questionListQuery } from "@/lib/validation/question";
import { listQuestions } from "@/server/services/questions";

export const metadata = { title: "Question bank · Admin" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const STATUSES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "ARCHIVED"];

export default async function QuestionsAdminPage({ searchParams }: PageProps<"/admin/questions">) {
  await requireRole("ADMIN");
  const sp = await searchParams;
  const parsed = questionListQuery.safeParse({ page: one(sp.page), q: one(sp.q) || undefined, status: one(sp.status) || undefined, subject: one(sp.subject) || undefined, pageSize: 15 });
  const f = parsed.success ? parsed.data : questionListQuery.parse({ pageSize: 15 });
  const list = await listQuestions(f);

  return (
    <main className="mx-auto max-w-6xl p-6 lg:p-10">
      <PageHeader title="Question bank" description="Questions read from your uploaded papers. They are added by uploading a file (inside a test, or under Documents), not typed in here; you can edit, approve or remove them." actions={<Button asChild><Link href="/admin/documents"><FileUp />Upload a file</Link></Button>} />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={f.q} placeholder="Search question text" className="max-w-xs" />
        <Input name="subject" defaultValue={f.subject} placeholder="Subject" className="w-40" />
        <Select name="status" defaultValue={f.status ?? ""} className="w-44"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
        <Button variant="secondary" type="submit">Filter</Button>
      </form>
      <Table>
        <thead><tr><Th>Question</Th><Th>Subject / topic</Th><Th>Level</Th><Th>Marks</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {list.items.map((q) => {
            const row: QuestionRow = {
              id: q.id, type: q.type, statement: q.statement, subject: q.subject, topic: q.topic, difficulty: q.difficulty,
              marks: Number(q.marks), negativeMarks: Number(q.negativeMarks), explanation: q.explanation, status: q.status,
              options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
            };
            return (
              <tr key={q.id}>
                <Td className="max-w-sm"><p className="line-clamp-2">{q.statement}</p></Td>
                <Td className="text-xs text-muted">{q.subject ?? "—"}{q.topic ? ` / ${q.topic}` : ""}</Td>
                <Td><Badge tone={q.difficulty === "EASY" ? "success" : q.difficulty === "HARD" ? "danger" : "warning"}>{q.difficulty.toLowerCase()}</Badge></Td>
                <Td>+{Number(q.marks)} / −{Number(q.negativeMarks)}</Td>
                <Td><StatusBadge status={q.status} /></Td>
                <Td><div className="flex items-center justify-end gap-1">
                  {q.status !== "APPROVED" && q.status !== "ARCHIVED" && <ActionButton label="Approve" method="PATCH" url={`/api/admin/questions/${q.id}`} body={{ status: "APPROVED" }} variant="default" success="Question approved" />}
                  <QuestionDialog question={row} />
                  <ActionButton label="Delete" method="DELETE" url={`/api/admin/questions/${q.id}`} variant="danger" confirm="Delete this question? If it is used in a test it will be archived instead." success="Question deleted" archivedMessage="Question archived" />
                </div></Td>
              </tr>
            );
          })}
          {list.items.length === 0 && <tr><Td colSpan={6} className="py-8 text-center text-muted">No questions yet. <Link className="text-brand underline" href="/admin/documents">Upload a file</Link> or open a test and use “Import questions from a file”.</Td></tr>}
        </tbody>
      </Table>
      <Pagination page={list.page} totalPages={list.totalPages} total={list.total} basePath="/admin/questions" params={{ q: f.q, subject: f.subject, status: f.status }} />
    </main>
  );
}
