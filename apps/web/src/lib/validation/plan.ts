import { z } from "zod";

const status = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);

export const planCreate = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(500).nullish(),
  pricePaise: z.number().int().min(100, "Minimum price is ₹1").max(10_000_000),
  /** null = lifetime */
  durationDays: z.number().int().min(1).max(3650).nullable().default(null),
  features: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
  highlight: z.boolean().default(false),
  status: status.default("DRAFT"),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export const planUpdate = planCreate.partial();
export type PlanCreate = z.infer<typeof planCreate>;
