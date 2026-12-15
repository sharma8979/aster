import { route, parseBody } from "@/lib/api/http";
import { testUpdate } from "@/lib/validation/test";
import { getTestAdmin, removeTest, updateTest } from "@/server/services/tests";

export const GET = route("ADMIN", ({ params }) => getTestAdmin(params.id));
export const PATCH = route("ADMIN", async ({ req, user, params }) => updateTest(user, params.id, await parseBody(req, testUpdate)));
export const DELETE = route("ADMIN", ({ user, params }) => removeTest(user, params.id));
