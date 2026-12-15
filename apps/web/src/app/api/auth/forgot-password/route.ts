import { publicRoute, parseBody } from "@/lib/api/http";
import { forgotSchema } from "@/lib/validation/auth";
import { requestPasswordReset } from "@/server/services/auth-tokens";
import { rateLimit } from "@/lib/rate-limit";

// Same answer whether or not the email has an account. Limited per IP and per address (no mailbox flooding).
export const POST = publicRoute(async (req) => {
  const { email } = await parseBody(req, forgotSchema);
  if ((await rateLimit(`forgot:${email}`, 3, 60 * 60_000)).ok) await requestPasswordReset(email);
  return { ok: true };
}, { bucket: "forgot", limit: 10, windowMs: 60 * 60_000 });
