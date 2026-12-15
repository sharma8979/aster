import { z } from "zod";

const status = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]);
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens").max(80);

export const categoryCreate = z.object({
  name: z.string().trim().min(2).max(80),
  slug: slug.optional(),
  description: z.string().trim().max(1000).nullish(),
  icon: z.string().trim().max(40).nullish(),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  status: status.default("DRAFT"),
});
export const categoryUpdate = categoryCreate.partial();

export const examinationCreate = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(2).max(100),
  slug: slug.optional(),
  description: z.string().trim().max(2000).nullish(),
  status: status.default("DRAFT"),
});
export const examinationUpdate = examinationCreate.partial();

export const seriesCreate = z
  .object({
    examinationId: z.string().min(1),
    title: z.string().trim().min(3).max(140),
    slug: slug.optional(),
    description: z.string().trim().max(4000).nullish(),
    difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).default("MEDIUM"),
    isFree: z.boolean().default(false),
    pricePaise: z.number().int().min(0).max(10_000_000).default(0),
    validityDays: z.number().int().min(1).max(3650).nullish(),
    status: status.default("DRAFT"),
  })
  .refine((s) => (s.isFree ? s.pricePaise === 0 : s.pricePaise >= 100), {
    message: "Free series must cost 0; paid series must cost at least ₹1 (100 paise)",
    path: ["pricePaise"],
  });
// Partial update: cross-field price rule is re-checked in the service against the merged record.
export const seriesUpdate = z.object({
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(4000).nullable(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
  isFree: z.boolean(),
  pricePaise: z.number().int().min(0).max(10_000_000),
  validityDays: z.number().int().min(1).max(3650).nullable(),
  status,
}).partial();

export type CategoryCreate = z.infer<typeof categoryCreate>;
export type ExaminationCreate = z.infer<typeof examinationCreate>;
export type SeriesCreate = z.infer<typeof seriesCreate>;
