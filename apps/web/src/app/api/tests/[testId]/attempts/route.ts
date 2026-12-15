import { route } from "@/lib/api/http";
import { startAttempt } from "@/server/services/attempts";

// Starting is cheap but must not be spammable.
export const POST = route("STUDENT", ({ user, params }) => startAttempt(user, params.testId), { limit: 30, bucket: "attempt-start" });
