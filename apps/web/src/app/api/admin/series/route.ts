import { z } from "zod";
import { route, parseBody, parseQuery, paginationSchema } from "@/lib/api/http";
import { seriesCreate } from "@/lib/validation/catalogue";
import { createSeries, listSeriesAdmin } from "@/server/services/catalogue-admin";

const query = paginationSchema.extend({ examinationId: z.string().optional(), status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional() });
export const GET = route("ADMIN", ({ req }) => listSeriesAdmin(parseQuery(req, query)));
export const POST = route("ADMIN", async ({ req, user }) => createSeries(user, await parseBody(req, seriesCreate)));
