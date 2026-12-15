import { notFound, redirect } from "next/navigation";
import { ExamClient } from "@/components/exam/exam-client";
import { AppError } from "@/lib/api/http";
import { requireRole } from "@/lib/auth/guards";
import { getAttemptForExam } from "@/server/services/attempts";

export const metadata = { title: "Exam in progress" };

export default async function AttemptPage({ params }: PageProps<"/attempt/[id]">) {
  const user = await requireRole("STUDENT");
  const { id } = await params;
  const data = await getAttemptForExam(user, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  if (data.finished) redirect(`/attempt/${id}/result`); // submitted, or expired and just auto-submitted
  return <ExamClient key={data.attemptId} payload={data} />;
}
