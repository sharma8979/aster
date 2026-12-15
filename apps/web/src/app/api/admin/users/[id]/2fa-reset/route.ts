import { route } from "@/lib/api/http";
import { adminResetTwoFactor } from "@/server/services/two-factor";

// Super admin only (checked in the service): for users who lost both their phone and recovery codes.
export const POST = route("ADMIN", async ({ user, params }) => {
  await adminResetTwoFactor(user, params.id);
  return { ok: true };
}, { bucket: "2fa-reset", limit: 20 });
