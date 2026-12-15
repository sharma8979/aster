import { route, parseBody } from "@/lib/api/http";
import { twoFactorConfirm } from "@/lib/validation/auth";
import { regenerateRecoveryCodes } from "@/server/services/two-factor";

export const POST = route("STUDENT", async ({ req, user }) => {
  const b = await parseBody(req, twoFactorConfirm);
  return regenerateRecoveryCodes(user.id, b.password, b.code);
}, { bucket: "2fa", limit: 10 });
