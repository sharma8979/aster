import { route } from "@/lib/api/http";
import { getAttemptForExam } from "@/server/services/attempts";

export const GET = route("STUDENT", ({ user, params }) => getAttemptForExam(user, params.id), { limit: 300, bucket: "attempt-read" });
