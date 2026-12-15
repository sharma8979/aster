import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { forbidden, notFound, page } from "@/lib/api/http";
import { hashPassword } from "@/lib/auth/password";
import { userChangeError, type UserChange } from "@/lib/auth/user-rules";
import type { AppRole } from "@/lib/auth/rbac";

type Actor = { id: string; role: AppRole };

const safe = { twoFactorEnabled: true, id: true, email: true, name: true, role: true, status: true, createdAt: true } as const;

export async function listUsers(p: { page: number; pageSize: number; q?: string; role?: AppRole; status?: "ACTIVE" | "SUSPENDED" }) {
  const where: Prisma.UserWhereInput = {
    ...(p.role && { role: p.role }),
    ...(p.status && { status: p.status }),
    ...(p.q && { OR: [{ email: { contains: p.q, mode: "insensitive" } }, { name: { contains: p.q, mode: "insensitive" } }] }),
  };
  const [items, total] = await Promise.all([
    prisma.user.findMany({ where, select: safe, orderBy: { createdAt: "desc" }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
    prisma.user.count({ where }),
  ]);
  return page(items, total, p);
}

export async function updateUser(actor: Actor, id: string, change: UserChange & { name?: string }) {
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true } });
  if (!target) throw notFound("User");
  const err = userChangeError(actor, target, change);
  if (err) throw forbidden(err);
  return prisma.$transaction(async (tx) => {
    const row = await tx.user.update({ where: { id }, data: change, select: safe });
    await audit(actor.id, change.role ? "user.role" : "user.update", "User", id, change as Prisma.InputJsonValue, tx);
    return row;
  });
}

/** Super-admin only (enforced by the route): creates ADMIN / SUPER_ADMIN accounts. */
export async function createStaff(actor: Actor, input: { email: string; name: string; password: string; role: "ADMIN" | "SUPER_ADMIN" }) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.user.create({
      data: { email: input.email, name: input.name, role: input.role, passwordHash: await hashPassword(input.password) },
      select: safe,
    });
    await audit(actor.id, "user.create_staff", "User", row.id, { role: input.role }, tx);
    return row;
  });
}
