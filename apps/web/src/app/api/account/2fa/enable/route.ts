import { route, parseBody } from "@/lib/api/http";
import { twoFactorCode } from "@/lib/validation/auth";
import { enableTwoFactor } from "@/server/services/two-factor";

export const POST = route("STUDENT", async ({ req, user }) => enableTwoFactor(user.id, (await parseBody(req, twoFactorCode)).code), { bucket: "2fa", limit: 10 });
