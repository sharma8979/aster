import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { badRequest } from "@/lib/api/http";
import { hashPassword } from "@/lib/auth/password";
import { sendMail } from "@/lib/mailer";

const RESET_TTL = 60 * 60_000; // 1 hour
const VERIFY_TTL = 24 * 60 * 60_000; // 24 hours
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const baseUrl = () => (process.env.AUTH_URL ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

type TokenType = "PASSWORD_RESET" | "EMAIL_VERIFY";

async function issue(userId: string, type: TokenType, ttlMs: number) {
  const raw = randomBytes(32).toString("hex");
  // a newer link replaces older unused ones of the same kind
  await prisma.$transaction([
    prisma.authToken.deleteMany({ where: { userId, type, usedAt: null } }),
    prisma.authToken.create({ data: { userId, type, tokenHash: sha(raw), expiresAt: new Date(Date.now() + ttlMs) } }),
  ]);
  return raw;
}

/** Marks the token used and returns its user, or null when unknown, expired or already used (atomic). */
async function consume(raw: string, type: TokenType) {
  const hash = sha(raw);
  const claimed = await prisma.authToken.updateMany({ where: { tokenHash: hash, type, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) return null;
  const row = await prisma.authToken.findUnique({ where: { tokenHash: hash }, select: { userId: true } });
  return row?.userId ?? null;
}

/** Always succeeds from the caller's view, so the form cannot be used to find out which emails have accounts. */
export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true, status: true } });
  if (!user?.passwordHash || user.status !== "ACTIVE") return;
  const token = await issue(user.id, "PASSWORD_RESET", RESET_TTL);
  // A mail outage must not change the answer: otherwise the error would reveal which emails have accounts.
  await sendMail({
    to: email,
    subject: "Reset your TestMaster password",
    text: `We received a request to reset your password.\n\nOpen this link within 1 hour:\n${baseUrl()}/reset-password?token=${token}\n\nIf you did not ask for this, ignore this email - your password stays the same.`,
  }).catch((e) => console.error("[mail] password reset email failed", e));
  await audit(user.id, "account.password_reset_requested", "User", user.id);
}

export async function resetPassword(token: string, newPassword: string) {
  const userId = await consume(token, "PASSWORD_RESET");
  if (!userId) throw badRequest("This reset link is invalid or has expired. Request a new one.");
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    // sessionVersion bump signs the user out everywhere
    await tx.user.update({ where: { id: userId }, data: { passwordHash, sessionVersion: { increment: 1 }, signupOtpPending: false } });
    await tx.authToken.deleteMany({ where: { userId, type: "PASSWORD_RESET" } });
    await audit(userId, "account.password_reset", "User", userId, undefined, tx);
  });
}

export async function sendVerificationEmail(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } });
  if (!user || user.emailVerified) return { already: !!user?.emailVerified };
  const token = await issue(userId, "EMAIL_VERIFY", VERIFY_TTL);
  await sendMail({
    to: user.email,
    subject: "Verify your TestMaster email",
    text: `Welcome to TestMaster.\n\nConfirm your email address with this link (valid for 24 hours):\n${baseUrl()}/verify-email?token=${token}`,
  });
  return { already: false };
}

export async function verifyEmail(token: string) {
  const userId = await consume(token, "EMAIL_VERIFY");
  if (!userId) throw badRequest("This verification link is invalid or has expired.");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { emailVerified: new Date(), signupOtpPending: false } });
    await audit(userId, "account.email_verified", "User", userId, undefined, tx);
  });
}
