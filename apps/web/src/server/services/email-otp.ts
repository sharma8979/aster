import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { mailDeliverable, sendMail } from "@/lib/mailer";

/** Emailed 6-digit codes: used to confirm a new sign-up and (optionally) at every sign-in. */
export type OtpPurpose = "OTP_SIGNUP" | "OTP_LOGIN";

const TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const hashCode = (userId: string, code: string) => createHash("sha256").update(`${userId}:${code}`).digest("hex");

const COPY: Record<OtpPurpose, { subject: string; lead: string }> = {
  OTP_SIGNUP: { subject: "Your TestMaster verification code", lead: "Use this code to finish creating your TestMaster account." },
  OTP_LOGIN: { subject: "Your TestMaster sign-in code", lead: "Use this code to sign in to TestMaster." },
};

/** Sends a fresh code (older unused ones are replaced). Quietly does nothing when asked too often. */
export async function sendOtp(userId: string, purpose: OtpPurpose): Promise<boolean> {
  if (!(await rateLimit(`otp-send:${userId}`, 5, 10 * 60_000)).ok) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return false;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await prisma.$transaction([
    prisma.authToken.deleteMany({ where: { userId, type: purpose, usedAt: null } }),
    prisma.authToken.create({ data: { userId, type: purpose, tokenHash: hashCode(userId, code), expiresAt: new Date(Date.now() + TTL_MS) } }),
  ]);
  await sendMail({
    to: user.email,
    subject: COPY[purpose].subject,
    text: `${COPY[purpose].lead}\n\nYour code: ${code}\n\nIt works for 10 minutes. If you did not ask for it, ignore this email and do not share the code with anyone.`,
  }).catch((e) => console.error("[mail] otp email failed", e));
  return true;
}

/** Checks a code: single use, 10 minute life, locked after 5 wrong guesses (the code is only 6 digits). */
export async function verifyOtp(userId: string, purpose: OtpPurpose, rawCode: string): Promise<boolean> {
  const code = rawCode.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return false;
  const row = await prisma.authToken.findFirst({ where: { userId, type: purpose, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!row) return false;
  // count the guess first (atomically) so parallel requests cannot exceed the limit
  const counted = await prisma.authToken.updateMany({ where: { id: row.id, attempts: { lt: MAX_ATTEMPTS }, usedAt: null }, data: { attempts: { increment: 1 } } });
  if (counted.count !== 1) return false;
  const a = Buffer.from(hashCode(userId, code)), b = Buffer.from(row.tokenHash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  const used = await prisma.authToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  return used.count === 1;
}

export { mailDeliverable };
