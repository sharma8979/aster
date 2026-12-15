import "server-only";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { AppError, badRequest, conflict, forbidden, notFound } from "@/lib/api/http";
import { verifyPassword } from "@/lib/auth/password";
import { rateLimit } from "@/lib/rate-limit";
import { mailDeliverable } from "@/lib/mailer";
import { sendOtp, verifyOtp } from "@/server/services/email-otp";
import { decryptSecret, encryptSecret, hashRecovery, looksLikeRecovery, newRecoveryCodes, newSecret, otpauthUri, verifyTotp } from "@/lib/totp";

type Actor = { id: string; role: "STUDENT" | "ADMIN" | "SUPER_ADMIN" };

export async function twoFactorStatus(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorRecovery: true } });
  if (!u) throw notFound("Account");
  return { enabled: u.twoFactorEnabled, recoveryCodesLeft: u.twoFactorRecovery.length };
}

/** Re-checks the account password before any change to two-factor (a stolen session must not be able to switch it off). */
async function requirePassword(userId: string, password: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!u?.passwordHash) throw badRequest("This account signs in without a password");
  if (!(await rateLimit(`2fa-pw:${userId}`, 8, 15 * 60_000)).ok) throw new AppError(429, "Too many attempts. Try again later.", "rate_limited");
  if (!(await verifyPassword(password, u.passwordHash))) throw badRequest("Your password is incorrect");
}

/** Step 1: create a pending secret. Nothing changes for sign-in until the user proves the app works (step 2). */
export async function startSetup(userId: string, password: string) {
  await requirePassword(userId, password);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, twoFactorEnabled: true } });
  if (u.twoFactorEnabled) throw conflict("Two-factor authentication is already on");
  const secret = newSecret();
  await prisma.user.update({ where: { id: userId }, data: { twoFactorSecret: encryptSecret(secret) } });
  return { secret, otpauthUri: otpauthUri(secret, u.email) };
}

/** Step 2: the user types a code from their app; on success two-factor turns on and recovery codes are shown once. */
export async function enableTwoFactor(userId: string, code: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorSecret: true } });
  if (u.twoFactorEnabled) throw conflict("Two-factor authentication is already on");
  if (!u.twoFactorSecret) throw badRequest("Start the setup first");
  if (!(await rateLimit(`2fa-code:${userId}`, 8, 15 * 60_000)).ok) throw badRequest("Too many attempts. Try again later.");
  const step = verifyTotp(decryptSecret(u.twoFactorSecret), code);
  if (step === null) throw badRequest("That code is not right. Check the time on your phone and try again.");
  const codes = newRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { twoFactorEnabled: true, twoFactorLastStep: step, twoFactorRecovery: codes.map(hashRecovery) } });
    await audit(userId, "account.2fa_enabled", "User", userId, undefined, tx);
  });
  return { recoveryCodes: codes };
}

/** Checks a login/confirmation code: an authenticator code (replay-protected) or a one-time recovery code. */
export async function verifySecondFactor(userId: string, rawCode: string): Promise<boolean> {
  if (!rawCode) return false;
  if (!(await rateLimit(`2fa-code:${userId}`, 8, 15 * 60_000)).ok) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorSecret: true, twoFactorLastStep: true } });
  if (!u?.twoFactorEnabled || !u.twoFactorSecret) return false;

  if (looksLikeRecovery(rawCode)) {
    // atomic: the code is removed in the same statement that finds it, so two requests cannot both use it
    const h = hashRecovery(rawCode);
    const n = await prisma.$executeRaw`UPDATE users SET "twoFactorRecovery" = array_remove("twoFactorRecovery", ${h}) WHERE id = ${userId} AND ${h} = ANY("twoFactorRecovery")`;
    if (n === 1) await audit(userId, "account.2fa_recovery_used", "User", userId);
    return n === 1;
  }
  const step = verifyTotp(decryptSecret(u.twoFactorSecret), rawCode, Date.now(), u.twoFactorLastStep);
  if (step === null) return false;
  // atomic replay guard: only one request can advance the step
  const claimed = await prisma.user.updateMany({ where: { id: userId, OR: [{ twoFactorLastStep: null }, { twoFactorLastStep: { lt: step } }] }, data: { twoFactorLastStep: step } });
  return claimed.count === 1;
}

export async function disableTwoFactor(userId: string, password: string, code: string) {
  await requirePassword(userId, password);
  if (!(await verifySecondFactor(userId, code))) throw badRequest("That code is not right");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastStep: null, twoFactorRecovery: [] } });
    await audit(userId, "account.2fa_disabled", "User", userId, undefined, tx);
  });
}

export async function regenerateRecoveryCodes(userId: string, password: string, code: string) {
  await requirePassword(userId, password);
  if (!(await verifySecondFactor(userId, code))) throw badRequest("That code is not right");
  const codes = newRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { twoFactorRecovery: codes.map(hashRecovery) } });
    await audit(userId, "account.2fa_recovery_regenerated", "User", userId, undefined, tx);
  });
  return { recoveryCodes: codes };
}

/** Lost phone and lost recovery codes: a super admin can switch two-factor off so the user can sign in and set it up again. */
export async function adminResetTwoFactor(actor: Actor, targetId: string) {
  if (actor.role !== "SUPER_ADMIN") throw forbidden("Only a super admin can reset two-factor");
  if (actor.id === targetId) throw forbidden("Use your own settings to change your two-factor");
  const t = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, twoFactorEnabled: true } });
  if (!t) throw notFound("User");
  await prisma.$transaction(async (tx) => {
    // sessionVersion bump: whoever holds a session right now is signed out too
    await tx.user.update({ where: { id: targetId }, data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastStep: null, twoFactorRecovery: [], sessionVersion: { increment: 1 } } });
    await audit(actor.id, "admin.2fa_reset", "User", targetId, undefined, tx);
  });
}

export type SecondStep = "none" | "totp" | "email-signup" | "email-login";

type StepUser = { twoFactorEnabled: boolean; signupOtpPending: boolean; emailOtpLogin: boolean };
/** Which extra proof this account must give after the password. The authenticator app wins over email codes. */
export function secondStepFor(u: StepUser): SecondStep {
  if (u.twoFactorEnabled) return "totp";
  if (u.signupOtpPending) return "email-signup";
  if (u.emailOtpLogin) return "email-login";
  return "none";
}

/** Verifies the second step at sign-in (called from the credentials provider). A signup code also confirms the email. */
export async function checkSecondStep(user: StepUser & { id: string }, code: string): Promise<boolean> {
  switch (secondStepFor(user)) {
    case "none": return true;
    case "totp": return verifySecondFactor(user.id, code);
    case "email-login": return verifyOtpLimited(user.id, "OTP_LOGIN", code);
    case "email-signup": {
      if (!(await verifyOtpLimited(user.id, "OTP_SIGNUP", code))) return false;
      await prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: user.id }, data: { signupOtpPending: false, emailVerified: new Date() } });
        await audit(user.id, "account.signup_verified", "User", user.id, undefined, tx);
      });
      return true;
    }
  }
}

async function verifyOtpLimited(userId: string, purpose: "OTP_SIGNUP" | "OTP_LOGIN", code: string) {
  if (!(await rateLimit(`otp-verify:${userId}`, 15, 15 * 60_000)).ok) return false;
  return verifyOtp(userId, purpose, code);
}

/** Used by the sign-in action: is the password right, and what else is needed? Sends the email code when one is due. */
export async function loginPrecheck(email: string, password: string, opts: { send?: boolean } = {}): Promise<{ ok: boolean; needsCode: boolean; method?: "totp" | "email"; signup?: boolean }> {
  if (!(await rateLimit(`login-pre:${email}`, 20, 15 * 60_000)).ok) return { ok: false, needsCode: false };
  const u = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true, status: true, twoFactorEnabled: true, signupOtpPending: true, emailOtpLogin: true } });
  if (!u?.passwordHash || u.status !== "ACTIVE") return { ok: false, needsCode: false };
  if (!(await verifyPassword(password, u.passwordHash))) return { ok: false, needsCode: false };
  const step = secondStepFor(u);
  if (step === "none") return { ok: true, needsCode: false };
  if (step === "totp") return { ok: true, needsCode: true, method: "totp" };
  if (opts.send) await sendOtp(u.id, step === "email-signup" ? "OTP_SIGNUP" : "OTP_LOGIN");
  return { ok: true, needsCode: true, method: "email", signup: step === "email-signup" };
}

/** Turn the optional email code at sign-in on or off (password required; needs a verified, reachable email). */
export async function setEmailOtpLogin(userId: string, enabled: boolean, password: string) {
  await requirePassword(userId, password);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerified: true, signupOtpPending: true, emailOtpLogin: true } });
  if (enabled) {
    if (!mailDeliverable()) throw badRequest("Email is not set up on this server, so email codes cannot be delivered yet");
    if (!u.emailVerified || u.signupOtpPending) throw badRequest("Verify your email address first");
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { emailOtpLogin: enabled } });
    await audit(userId, enabled ? "account.email_otp_on" : "account.email_otp_off", "User", userId, undefined, tx);
  });
  return { enabled };
}
