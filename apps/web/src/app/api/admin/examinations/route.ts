import { z } from "zod";
import { route, parseBody, parseQuery, paginationSchema } from "@/lib/api/http";
import { examinationCreate } from "@/lib/validation/catalogue";
import { createExamination, listExaminations } from "@/server/services/catalogue-admin";

const query = paginationSchema.extend({ categoryId: z.string().optional() });
export const GET = route("ADMIN", ({ req }) => listExaminations(parseQuery(req, query)));
export const POST = route("ADMIN", async ({ req, user }) => createExamination(user, await parseBody(req, examinationCreate)));
