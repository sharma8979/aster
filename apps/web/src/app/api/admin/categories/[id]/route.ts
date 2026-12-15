import { route, parseBody, notFound } from "@/lib/api/http";
import { prisma } from "@/lib/db/prisma";
import { categoryUpdate } from "@/lib/validation/catalogue";
import { removeCategory, updateCategory } from "@/server/services/catalogue-admin";

export const GET = route("ADMIN", async ({ params }) => (await prisma.examCategory.findUnique({ where: { id: params.id } })) ?? Promise.reject(notFound("Category")));
export const PATCH = route("ADMIN", async ({ req, user, params }) => updateCategory(user, params.id, await parseBody(req, categoryUpdate)));
export const DELETE = route("ADMIN", ({ user, params }) => removeCategory(user, params.id));
