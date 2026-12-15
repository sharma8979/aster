import { z } from "zod";
import { route, parseBody, parseQuery } from "@/lib/api/http";
import { passwordSchema } from "@/lib/validation/auth";
import { userListQuery } from "@/lib/validation/user";
import { createStaff, listUsers } from "@/server/services/users";

const staff = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().min(2).max(80),
  password: passwordSchema,
  role: z.enum(["ADMIN", "SUPER_ADMIN"]).default("ADMIN"),
});
export const GET = route("ADMIN", ({ req }) => listUsers(parseQuery(req, userListQuery)));
export const POST = route("SUPER_ADMIN", async ({ req, user }) => createStaff(user, await parseBody(req, staff)));
