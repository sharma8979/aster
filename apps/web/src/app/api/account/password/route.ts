import { route, parseBody } from "@/lib/api/http";
import { passwordChange } from "@/lib/validation/account";
import { changePassword } from "@/server/services/account";

// Tight limit: this endpoint checks a password, so it must not be usable for guessing.
export const POST = route("STUDENT", async ({ req, user }) => changePassword(user.id, await parseBody(req, passwordChange)), { bucket: "password", limit: 5 });
