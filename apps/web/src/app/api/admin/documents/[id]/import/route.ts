import { route, parseBody } from "@/lib/api/http";
import { importBody } from "@/lib/validation/document";
import { importQuestions } from "@/server/services/documents";

export const POST = route("ADMIN", async ({ req, user, params }) => importQuestions(user, params.id, await parseBody(req, importBody)));
