import { publicRoute, parseBody } from "@/lib/api/http";
import { resetSchema } from "@/lib/validation/auth";
import { resetPassword } from "@/server/services/auth-tokens";

export const POST = publicRoute(async (req) => {
  const { token, newPassword } = await parseBody(req, resetSchema);
  await resetPassword(token, newPassword);
  return { ok: true };
}, { bucket: "reset", limit: 10, windowMs: 15 * 60_000 });
