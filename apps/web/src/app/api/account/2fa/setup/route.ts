import { route, parseBody } from "@/lib/api/http";
import { twoFactorStart } from "@/lib/validation/auth";
import { startSetup } from "@/server/services/two-factor";

export const POST = route("STUDENT", async ({ req, user }) => startSetup(user.id, (await parseBody(req, twoFactorStart)).password), { bucket: "2fa", limit: 10 });
