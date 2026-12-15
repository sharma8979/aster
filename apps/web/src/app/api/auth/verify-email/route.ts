import { publicRoute, parseBody } from "@/lib/api/http";
import { tokenSchema } from "@/lib/validation/auth";
import { verifyEmail } from "@/server/services/auth-tokens";

export const POST = publicRoute(async (req) => {
  const { token } = await parseBody(req, tokenSchema);
  await verifyEmail(token);
  return { ok: true };
}, { bucket: "verify", limit: 20, windowMs: 15 * 60_000 });
