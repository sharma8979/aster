import { route, parseBody, notFound } from "@/lib/api/http";
import { prisma } from "@/lib/db/prisma";
import { examinationUpdate } from "@/lib/validation/catalogue";
import { removeExamination, updateExamination } from "@/server/services/catalogue-admin";

export const GET = route("ADMIN", async ({ params }) => (await prisma.examination.findUnique({ where: { id: params.id } })) ?? Promise.reject(notFound("Examination")));
export const PATCH = route("ADMIN", async ({ req, user, params }) => updateExamination(user, params.id, await parseBody(req, examinationUpdate)));
export const DELETE = route("ADMIN", ({ user, params }) => removeExamination(user, params.id));
