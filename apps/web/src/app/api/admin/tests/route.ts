import { z } from "zod";
import { route, parseBody, parseQuery, paginationSchema } from "@/lib/api/http";
import { testCreate } from "@/lib/validation/test";
import { createTest, listTests } from "@/server/services/tests";

const query = paginationSchema.extend({ seriesId: z.string().optional() });
export const GET = route("ADMIN", ({ req }) => listTests(parseQuery(req, query)));
export const POST = route("ADMIN", async ({ req, user }) => createTest(user, await parseBody(req, testCreate)));
