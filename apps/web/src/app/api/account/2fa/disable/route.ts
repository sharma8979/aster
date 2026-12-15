import { route, parseBody } from "@/lib/api/http";
import { twoFactorConfirm } from "@/lib/validation/auth";
import { disableTwoFactor } from "@/server/services/two-factor";

export const POST = route("STUDENT", async ({ req, user }) => {
  const b = await parseBody(req, twoFactorConfirm);
  await disableTwoFactor(user.id, b.password, b.code);
  return { ok: true };
}, { bucket: "2fa", limit: 10 });
