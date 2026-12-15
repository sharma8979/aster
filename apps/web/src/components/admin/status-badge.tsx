import { Badge } from "@/components/ui/badge";

const tone = {
  PUBLISHED: "success", APPROVED: "success", ACTIVE: "success",
  DRAFT: "neutral", PENDING_REVIEW: "warning", ARCHIVED: "neutral", REJECTED: "danger", SUSPENDED: "danger",
} as const;

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={tone[status as keyof typeof tone] ?? "neutral"}>{status.replace("_", " ").toLowerCase()}</Badge>;
}
