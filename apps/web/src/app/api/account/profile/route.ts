import { route, parseBody } from "@/lib/api/http";
import { profileUpdate } from "@/lib/validation/account";
import { updateProfile } from "@/server/services/account";

export const PATCH = route("STUDENT", async ({ req, user }) => updateProfile(user.id, await parseBody(req, profileUpdate)), { bucket: "account", limit: 30 });
