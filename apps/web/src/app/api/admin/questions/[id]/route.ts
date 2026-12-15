import { route, parseBody } from "@/lib/api/http";
import { questionUpdate } from "@/lib/validation/question";
import { getQuestion, removeQuestion, updateQuestion } from "@/server/services/questions";

export const GET = route("ADMIN", ({ params }) => getQuestion(params.id));
export const PATCH = route("ADMIN", async ({ req, user, params }) => updateQuestion(user, params.id, await parseBody(req, questionUpdate)));
export const DELETE = route("ADMIN", ({ user, params }) => removeQuestion(user, params.id));
