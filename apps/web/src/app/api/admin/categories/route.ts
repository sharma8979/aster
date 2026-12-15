import { route, parseBody, parseQuery, paginationSchema } from "@/lib/api/http";
import { categoryCreate } from "@/lib/validation/catalogue";
import { createCategory, listCategories } from "@/server/services/catalogue-admin";

export const GET = route("ADMIN", ({ req }) => listCategories(parseQuery(req, paginationSchema)));
export const POST = route("ADMIN", async ({ req, user }) => createCategory(user, await parseBody(req, categoryCreate)));
