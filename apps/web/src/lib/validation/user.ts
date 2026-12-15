import { z } from "zod";

export const userListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  role: z.enum(["STUDENT", "ADMIN", "SUPER_ADMIN"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
});
export const userUpdate = z.object({
  role: z.enum(["STUDENT", "ADMIN", "SUPER_ADMIN"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  name: z.string().trim().min(2).max(80).optional(),
}).refine((v) => Object.keys(v).length > 0, "Nothing to update");
