import { route } from "@/lib/api/http";
import { submitAttempt } from "@/server/services/attempts";

export const POST = route("STUDENT", async ({ user, params }) => Response.json(await submitAttempt(user, params.id)), { limit: 30, bucket: "attempt-submit" });
