import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { notFound } from "@/lib/api/http";
import { slugify } from "@/lib/slug";
import type { PlanCreate } from "@/lib/validation/plan";

type Actor = { id: string };

/** True when the user holds a running All-Access Pass: it unlocks every published series, current and future. */
export async function hasActivePass(userId: string, now = new Date()): Promise<boolean> {
  const row = await prisma.subscription.findFirst({
    where: { userId, status: "ACTIVE", startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    select: { id: true },
  });
  return !!row;
}

/** The pass the user is using right now (the one that ends last), for display. */
export async function getMyPass(userId: string, now = new Date()) {
  const rows = await prisma.subscription.findMany({
    where: { userId, status: "ACTIVE", startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    select: { id: true, plan: true, startsAt: true, endsAt: true },
  });
  if (rows.length === 0) return null;
  const lifetime = rows.find((r) => r.endsAt === null);
  return lifetime ?? rows.sort((a, b) => b.endsAt!.getTime() - a.endsAt!.getTime())[0];
}

/** All passes that are running or queued, for the renewal rule. */
export const myLivePasses = (userId: string, now = new Date()) =>
  prisma.subscription.findMany({ where: { userId, status: "ACTIVE", OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, select: { status: true, startsAt: true, endsAt: true } });

// ───────── public ─────────
export const listPublishedPlans = () =>
  prisma.accessPlan.findMany({
    where: { status: "PUBLISHED" }, orderBy: [{ sortOrder: "asc" }, { pricePaise: "asc" }],
    select: { id: true, name: true, description: true, pricePaise: true, durationDays: true, features: true, highlight: true },
  });

/** What a pass currently unlocks, for the pricing page ("N test series across M exams"). */
export async function passCoverage() {
  const where = { status: "PUBLISHED", examination: { status: "PUBLISHED", category: { status: "PUBLISHED" } } } as const;
  const [series, tests, exams] = await Promise.all([
    prisma.testSeries.count({ where }),
    prisma.test.count({ where: { status: "PUBLISHED", series: where } }),
    prisma.examination.count({ where: { status: "PUBLISHED", category: { status: "PUBLISHED" }, testSeries: { some: { status: "PUBLISHED" } } } }),
  ]);
  return { series, tests, exams };
}

// ───────── admin ─────────
async function uniqueSlug(wanted: string, ignoreId?: string) {
  let slug = wanted || "plan";
  for (let i = 2; ; i++) {
    const hit = await prisma.accessPlan.findUnique({ where: { slug }, select: { id: true } });
    if (!hit || hit.id === ignoreId) return slug;
    slug = `${wanted}-${i}`;
  }
}

export const listPlansAdmin = () =>
  prisma.accessPlan.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { _count: { select: { purchases: true, subscriptions: true } } } });

export async function createPlan(actor: Actor, input: PlanCreate) {
  const slug = await uniqueSlug(slugify(input.name));
  return prisma.$transaction(async (tx) => {
    const row = await tx.accessPlan.create({ data: { ...input, slug } });
    await audit(actor.id, "plan.create", "AccessPlan", row.id, { name: row.name, pricePaise: row.pricePaise, durationDays: row.durationDays }, tx);
    return row;
  });
}

export async function updatePlan(actor: Actor, id: string, input: Partial<PlanCreate>) {
  if (!(await prisma.accessPlan.findUnique({ where: { id }, select: { id: true } }))) throw notFound("Plan");
  // Existing passes keep the price/duration they were bought with; only new purchases see the change.
  return prisma.$transaction(async (tx) => {
    const row = await tx.accessPlan.update({ where: { id }, data: input as Prisma.AccessPlanUpdateInput });
    await audit(actor.id, input.status === "ARCHIVED" ? "plan.archive" : "plan.update", "AccessPlan", id, input as Prisma.InputJsonValue, tx);
    return row;
  });
}

export async function removePlan(actor: Actor, id: string) {
  const row = await prisma.accessPlan.findUnique({ where: { id }, include: { _count: { select: { purchases: true, subscriptions: true } } } });
  if (!row) throw notFound("Plan");
  return prisma.$transaction(async (tx) => {
    if (row._count.purchases + row._count.subscriptions > 0) {
      await tx.accessPlan.update({ where: { id }, data: { status: "ARCHIVED" } });
      await audit(actor.id, "plan.archive", "AccessPlan", id, undefined, tx);
      return { archived: true };
    }
    await tx.accessPlan.delete({ where: { id } });
    await audit(actor.id, "plan.delete", "AccessPlan", id, { name: row.name }, tx);
    return { archived: false };
  });
}
