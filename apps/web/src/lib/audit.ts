import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

type Tx = Prisma.TransactionClient | typeof prisma;

/** Append an audit record. Pass `tx` to make it atomic with the change it describes. */
export async function audit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata?: Prisma.InputJsonValue,
  tx: Tx = prisma,
) {
  await tx.auditLog.create({ data: { actorId, action, entityType, entityId, metadata } });
}
