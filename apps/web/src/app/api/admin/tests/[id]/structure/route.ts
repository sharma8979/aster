import { route, parseBody } from "@/lib/api/http";
import { testStructure } from "@/lib/validation/test";
import { setTestStructure } from "@/server/services/tests";

export const PUT = route("ADMIN", async ({ req, user, params }) => setTestStructure(user, params.id, await parseBody(req, testStructure)));
