import { route, parseBody } from "@/lib/api/http";
import { userUpdate } from "@/lib/validation/user";
import { updateUser } from "@/server/services/users";

export const PATCH = route("ADMIN", async ({ req, user, params }) => updateUser(user, params.id, await parseBody(req, userUpdate)));
