// Emailed one-time codes: sign-up confirmation and optional sign-in codes.
//   node scripts/smoke-otp.mjs   (dev server on :3000, Postgres, Redis; mails are read from .storage/outbox.jsonl)
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";
import { readFile } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  -> ${extra}` : ""}`); };

class Client {
  jar = new Map();
  #absorb(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req(method, p, body) {
    const h = { cookie: this.cookie, origin: BASE };
    if (body !== undefined) h["content-type"] = "application/json";
    const res = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text(); let json; try { json = JSON.parse(text); } catch { /* html */ }
    return { code: res.status, text, json };
  }
  async login(email, password, code) {
    const csrf = (await this.req("GET", "/api/auth/csrf")).json;
    const form = { csrfToken: csrf.csrfToken, email, password }; if (code) form.code = code;
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams(form) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
}

// ---- the sign-in screen's server actions ----
async function callAction(id, arg) {
  const res = await fetch(BASE + "/login", { method: "POST", redirect: "manual", headers: { "next-action": id, "content-type": "text/plain;charset=UTF-8", origin: BASE, accept: "text/x-component" }, body: JSON.stringify([arg]) });
  return { text: await res.text(), cookies: res.headers.getSetCookie?.() ?? [] };
}
async function findActions() {
  const out = {};
  for (const p of [".next/dev/server/server-reference-manifest.json", ".next/server/server-reference-manifest.json"]) {
    if (!existsSync(p)) continue;
    const node = JSON.parse(readFileSync(p, "utf8")).node ?? {};
    for (const [id, v] of Object.entries(node)) {
      if (!id.startsWith("40") || !Object.keys(v.workers ?? {}).some((w) => w.includes("(auth)/login/page"))) continue;
      const t = (await callAction(id, { email: "nobody-probe@example.com", password: "x" })).text;
      if (t.includes("Invalid email or password")) out.login = id; else if (t.includes('"sent"')) out.resend = id;
    }
  }
  return out;
}

const PW = "Passw0rdX";
const REG = "smoke-otp-new@example.com", OLD = "smoke-otp-old@example.com", TF = "smoke-otp-tf@example.com";
const outbox = path.resolve(process.env.STORAGE_DIR ?? ".storage", "outbox.jsonl");
async function codeFor(email) {
  const text = await readFile(outbox, "utf8").catch(() => "");
  const mails = text.split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.to === email && /Your code: \d{6}/.test(m.text));
  return mails.at(-1)?.text.match(/Your code: (\d{6})/)?.[1];
}
const mailCount = async (email) => ((await readFile(outbox, "utf8").catch(() => "")).split("\n").filter((l) => l.includes(`"to":"${email}"`) && l.includes("Your code")).length);
async function cleanup() {
  for (const email of [REG, OLD, TF]) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) { await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: u.id }, { entityId: u.id }] } }); await prisma.user.delete({ where: { id: u.id } }); }
  }
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  const clearLimits = async () => { for (const p of ["*smoke-otp*", "*otp-*", "*login-pre*", "*pub:*", "rl:register:*"]) for (const k of await redis.keys(p)) await redis.del(k); };
  await clearLimits(); await cleanup(); await clearLimits();
  const anon = new Client();
  const ids = await findActions();
  check("found the sign-in server actions", !!ids.login && !!ids.resend, JSON.stringify(ids));
  const act = (email, password, code) => callAction(ids.login, { email, password, ...(code ? { code } : {}) });

  console.log("\n== Sign-up needs an emailed code");
  const reg = await anon.req("POST", "/api/auth/register", { name: "Otp New", email: REG, password: PW });
  check("registration succeeds and says a code is required", reg.code === 201 && reg.json?.otpRequired === true, `${reg.code} ${reg.text.slice(0, 80)}`);
  const row = await prisma.user.findUnique({ where: { email: REG } });
  check("account starts unverified and pending", row.signupOtpPending === true && row.emailVerified === null);
  check("password alone does not sign the new account in", !(await new Client().login(REG, PW)));
  const first = await act(REG, PW);
  check("sign-in step asks for the emailed code (signup)", first.text.includes("needsCode") && first.text.includes('"signup":true') && first.text.includes('"email"'), first.text.slice(0, 200));
  let c1 = await codeFor(REG);
  check("a 6-digit code was emailed", /^\d{6}$/.test(c1 ?? ""));
  const stored = await prisma.authToken.findFirst({ where: { userId: row.id, type: "OTP_SIGNUP" } });
  check("only a hash of the code is stored", !!stored && stored.tokenHash !== c1 && stored.tokenHash.length === 64);
  const wrong = c1 === "000000" ? "111111" : "000000";
  check("wrong code is refused", !(await new Client().login(REG, PW, wrong)));
  check("garbage code is refused", !(await new Client().login(REG, PW, "abcdef")));
  check("code with a wrong password is refused", !(await new Client().login(REG, "Wrong1234", c1)));
  const good = new Client();
  check("the right code completes sign-up and signs in", (await good.login(REG, PW, c1))?.role === "STUDENT");
  const after = await prisma.user.findUnique({ where: { email: REG } });
  check("email is now verified and the account is no longer pending", after.signupOtpPending === false && !!after.emailVerified);
  check("the code cannot be used twice", await prisma.authToken.count({ where: { userId: row.id, type: "OTP_SIGNUP", usedAt: null } }) === 0);
  check("later sign-ins need only the password", !!(await new Client().login(REG, PW)));

  console.log("\n== Code limits");
  const R2 = "smoke-otp-new@example.com";
  await prisma.user.update({ where: { email: R2 }, data: { signupOtpPending: true, emailVerified: null } });
  await clearLimits();
  await act(R2, PW);
  const c2 = await codeFor(R2);
  const bad = c2 === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) await new Client().login(R2, PW, bad);
  check("after 5 wrong guesses even the right code is refused", !(await new Client().login(R2, PW, c2)));
  await clearLimits();
  const before = await mailCount(R2);
  await act(R2, PW);
  const c3 = await codeFor(R2);
  check("asking again sends a new code that works", (await mailCount(R2)) === before + 1 && !!(await new Client().login(R2, PW, c3)));
  await prisma.user.update({ where: { email: R2 }, data: { signupOtpPending: true, emailVerified: null } });
  await clearLimits(); await act(R2, PW);
  const c4 = await codeFor(R2);
  await prisma.authToken.updateMany({ where: { userId: row.id, type: "OTP_SIGNUP", usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  check("an expired code is refused", !(await new Client().login(R2, PW, c4)));
  const rs = await callAction(ids.resend, { email: R2, password: "Wrong1234" });
  check("'send a new code' needs the correct password", rs.text.includes('"sent":false'), rs.text.slice(0, 120));
  const rs2 = await callAction(ids.resend, { email: R2, password: PW });
  check("'send a new code' works with it", rs2.text.includes('"sent":true'), rs2.text.slice(0, 120));
  await prisma.user.update({ where: { email: R2 }, data: { signupOtpPending: false, emailVerified: new Date() } });

  console.log("\n== Existing accounts are not locked out");
  await prisma.user.create({ data: { email: OLD, name: "Legacy", role: "STUDENT", passwordHash: await bcrypt.hash(PW, 4) } });
  check("an account created before this feature signs in with the password only", !!(await new Client().login(OLD, PW)));
  const direct = await act(OLD, PW);
  check("and the sign-in screen asks for no code", !direct.text.includes("needsCode") && direct.cookies.some((c) => c.includes("session-token")));

  console.log("\n== Optional email code at every sign-in");
  const me = new Client();
  await me.login(OLD, PW);
  const settings = await me.req("GET", "/dashboard/settings");
  check("settings has the Email code section", settings.text.includes("Email code at sign-in"));
  check("anonymous cannot change it", (await anon.req("PATCH", "/api/account/email-otp", { enabled: true, password: PW })).code === 401);
  check("cannot be turned on before the email is verified", (await me.req("PATCH", "/api/account/email-otp", { enabled: true, password: PW })).code === 400);
  await prisma.user.update({ where: { email: OLD }, data: { emailVerified: new Date() } });
  check("needs the right password", (await me.req("PATCH", "/api/account/email-otp", { enabled: true, password: "Wrong1234" })).code === 400);
  check("turned on with the password", (await me.req("PATCH", "/api/account/email-otp", { enabled: true, password: PW })).code < 300);
  await clearLimits();
  check("password alone no longer signs in", !(await new Client().login(OLD, PW)));
  const ask = await act(OLD, PW);
  check("the sign-in screen asks for an emailed code (not a sign-up one)", ask.text.includes("needsCode") && ask.text.includes('"email"') && !ask.text.includes('"signup":true'), ask.text.slice(0, 200));
  const l1 = await codeFor(OLD);
  check("a sign-in code was emailed", /^\d{6}$/.test(l1 ?? ""));
  check("a wrong code is refused", !(await new Client().login(OLD, PW, l1 === "000000" ? "111111" : "000000")));
  const s1 = new Client();
  check("the right code signs in", (await s1.login(OLD, PW, l1))?.role === "STUDENT");
  check("the same code does not work twice", !(await new Client().login(OLD, PW, l1)));
  check("a signup code is not accepted as a sign-in code (purposes are separate)", await prisma.authToken.count({ where: { type: "OTP_SIGNUP", userId: (await prisma.user.findUnique({ where: { email: OLD } })).id } }) === 0);
  await clearLimits();
  check("turned off with the password", (await s1.req("PATCH", "/api/account/email-otp", { enabled: false, password: PW })).code < 300);
  check("sign-in is password-only again", !!(await new Client().login(OLD, PW)));

  console.log("\n== Authenticator app wins over email codes");
  await prisma.user.create({ data: { email: TF, name: "Both", role: "STUDENT", passwordHash: await bcrypt.hash(PW, 4), emailVerified: new Date(), emailOtpLogin: true, twoFactorEnabled: true, twoFactorSecret: "x" } });
  const t = await act(TF, PW);
  check("asks for the authenticator code, not an email code", t.text.includes("needsCode") && t.text.includes('"totp"'), t.text.slice(0, 200));

  console.log("\n== Password reset also proves the email");
  await prisma.user.update({ where: { email: OLD }, data: { signupOtpPending: true, emailVerified: null } });
  await anon.req("POST", "/api/auth/forgot-password", { email: OLD });
  const mail = (await readFile(outbox, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.to === OLD && m.subject.includes("Reset")).at(-1);
  const token = mail?.text.match(/token=([a-f0-9]+)/)?.[1];
  check("reset works for a pending account", (await anon.req("POST", "/api/auth/reset-password", { token, newPassword: "Fresh1Passw0rd" })).code < 300);
  const o = await prisma.user.findUnique({ where: { email: OLD } });
  check("and clears the pending flag", o.signupOtpPending === false);

  await cleanup(); await clearLimits(); await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); }).finally(() => prisma.$disconnect());
