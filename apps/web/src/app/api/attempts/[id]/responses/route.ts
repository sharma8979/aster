import { route, parseBody } from "@/lib/api/http";
import { saveBody } from "@/lib/validation/attempt";
import { saveResponses } from "@/server/services/attempts";

// Autosave: 201 would be misleading for an idempotent upsert, so the handler returns a Response.
export const PUT = route("STUDENT", async ({ req, user, params }) => {
  const { updates } = await parseBody(req, saveBody);
  return Response.json(await saveResponses(user, params.id, updates));
}, { limit: 600, bucket: "attempt-save" });
