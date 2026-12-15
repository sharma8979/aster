import { z } from "zod";
import { route, parseBody } from "@/lib/api/http";
import { setEmailOtpLogin } from "@/server/services/two-factor";

const body = z.object({ enabled: z.boolean(), password: z.string().min(1).max(200) });

// Optional extra step: an emailed 6-digit code at every sign-in. Re-checks the password.
export const PATCH = route("STUDENT", async ({ req, user }) => {
  const b = await parseBody(req, body);
  return setEmailOtpLogin(user.id, b.enabled, b.password);
}, { bucket: "2fa", limit: 10 });
