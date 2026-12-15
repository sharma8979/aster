import "server-only";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { badRequest, notFound } from "@/lib/api/http";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import type { PasswordChange, ProfileUpdate } from "@/lib/validation/account";

/** The signed-in user's own account. Never returns the password hash. */
export async function getAccount(userId: string) {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, phone: true, role: true, createdAt: true, passwordHash: true, emailVerified: true, emailOtpLogin: true, twoFactorEnabled: true, signupOtpPending: true },
  });
  if (!u) throw notFound("Account");
  const { passwordHash, ...rest } = u;
  return { ...rest, hasPassword: !!passwordHash };
}

export async function updateProfile(userId: string, input: ProfileUpdate) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.user.update({ where: { id: userId }, data: { name: input.name, phone: input.phone || null }, select: { id: true, name: true, phone: true } });
    await audit(userId, "account.profile_update", "User", userId, undefined, tx);
    return row;
  });
}

export async function changePassword(userId: string, input: PasswordChange) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!u) throw notFound("Account");
  if (!u.passwordHash) throw badRequest("This account signs in without a password");
  if (!(await verifyPassword(input.currentPassword, u.passwordHash))) throw badRequest("Your current password is incorrect");
  const passwordHash = await hashPassword(input.newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
    await audit(userId, "account.password_change", "User", userId, undefined, tx);
  });
  return { ok: true };
}
