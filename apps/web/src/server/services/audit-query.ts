import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { page } from "@/lib/api/http";

export async function listAuditLogs(p: { page: number; pageSize: number; entityType?: string; q?: string }) {
  const where: Prisma.AuditLogWhereInput = {
    ...(p.entityType && { entityType: p.entityType }),
    ...(p.q && { OR: [{ action: { contains: p.q, mode: "insensitive" } }, { actor: { email: { contains: p.q, mode: "insensitive" } } }] }),
  };
  const [items, total, types] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (p.page - 1) * p.pageSize, take: p.pageSize, include: { actor: { select: { email: true } } } }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" } }),
  ]);
  return { ...page(items, total, p), entityTypes: types.map((t) => t.entityType) };
}
