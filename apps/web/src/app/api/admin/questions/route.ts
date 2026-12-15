import { route, parseBody, parseQuery } from "@/lib/api/http";
import { questionCreate, questionListQuery } from "@/lib/validation/question";
import { createQuestion, listQuestions } from "@/server/services/questions";

export const GET = route("ADMIN", ({ req }) => listQuestions(parseQuery(req, questionListQuery)));
export const POST = route("ADMIN", async ({ req, user }) => createQuestion(user, await parseBody(req, questionCreate)));
