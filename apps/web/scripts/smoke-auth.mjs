// Sign-in recovery smoke test: password reset, email verification, session revocation.
//   node scripts/smoke-auth.mjs   (dev server on :3000, Postgres, Redis; mail goes to .storage/outbox.jsonl when SMTP is unset)
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";
import { readFile } from "node:fs/promises";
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
  async req(method, p, body, headers = {}) {
    const h = { cookie: this.cookie, origin: BASE, ...headers };
    if (body !== undefined) h["content-type"] = "application/json";
    const res = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text(); let json; try { json = JSON.parse(text); } catch { /* html */ }
    return { code: res.status, text, json };
  }
  async login(email, password) {
    const csrf = (await this.req("GET", "/api/auth/csrf")).json;
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email, password }) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
}

const EMAIL = "smoke-auth@example.com", OLD = "Passw0rdX", NEW = "Fresh1Passw0rd";
const outbox = path.resolve(process.env.STORAGE_DIR ?? ".storage", "outbox.jsonl");
async function mailsTo(email) {
  const text = await readFile(outbox, "utf8").catch(() => "");
  return text.split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.to === email);
}
const tokenIn = (mail) => mail?.text.match(/token=([a-f0-9]+)/)?.[1];
async function cleanup() {
  const u = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (u) { await prisma.auditLog.deleteMany({ where: { actorId: u.id } }); await prisma.user.delete({ where: { id: u.id } }); }
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  const clearLimits = async () => { for (const k of [...await redis.keys("*smoke-auth*"), ...await redis.keys("*pub:*"), ...await redis.keys("api:*:verify-mail")]) await redis.del(k); };
  await clearLimits(); await cleanup();
  const u = await prisma.user.create({ data: { email: EMAIL, name: "Auth Test", role: "STUDENT", passwordHash: await bcrypt.hash(OLD, 4) } });
  const anon = new Client();

  console.log("\n== Pages");
  for (const p of ["/forgot-password", "/reset-password?token=abc", "/verify-email?token=abc"]) check(`${p} renders for visitors`, (await anon.req("GET", p)).code === 200);
  check("sign-in page links to Forgot password", (await anon.req("GET", "/login")).text.includes("/forgot-password"));

  console.log("\n== Forgot password");
  check("bad email rejected", (await anon.req("POST", "/api/auth/forgot-password", { email: "nope" })).code === 400);
  const unknown = await anon.req("POST", "/api/auth/forgot-password", { email: "nobody-here@example.com" });
  const known = await anon.req("POST", "/api/auth/forgot-password", { email: EMAIL });
  check("same answer for unknown and known email (no account enumeration)", unknown.code === known.code && JSON.stringify(unknown.json) === JSON.stringify(known.json), `${unknown.code}/${known.code}`);
  check("cross-origin request blocked", (await anon.req("POST", "/api/auth/forgot-password", { email: EMAIL }, { origin: "https://evil.example" })).code === 403);
  check("nothing is mailed for an unknown address", (await mailsTo("nobody-here@example.com")).length === 0);
  const sent = await mailsTo(EMAIL);
  const token = tokenIn(sent.at(-1));
  check("reset mail sent with a token link", !!token && sent.at(-1).subject.includes("Reset"), String(sent.length));
  const stored = await prisma.authToken.findMany({ where: { userId: u.id } });
  check("only a hash of the token is stored", stored.length === 1 && stored[0].tokenHash !== token && stored[0].tokenHash.length === 64);

  const oldSession = new Client();
  check("user signed in before the reset", (await oldSession.login(EMAIL, OLD))?.role === "STUDENT");

  console.log("\n== Reset password");
  check("garbage token rejected", (await anon.req("POST", "/api/auth/reset-password", { token: "a".repeat(64), newPassword: NEW })).code === 400);
  check("weak password rejected", (await anon.req("POST", "/api/auth/reset-password", { token, newPassword: "short" })).code === 400);
  const done = await anon.req("POST", "/api/auth/reset-password", { token, newPassword: NEW });
  check("password reset with the link", done.code < 300, `${done.code} ${done.text.slice(0, 100)}`);
  check("link works only once", (await anon.req("POST", "/api/auth/reset-password", { token, newPassword: "Another1Passw0rd" })).code === 400);
  check("old password no longer works; new one does", !(await new Client().login(EMAIL, OLD)) && (await new Client().login(EMAIL, NEW))?.role === "STUDENT");
  check("session open before the reset is signed out", (await oldSession.req("PATCH", "/api/account/profile", { name: "Hijack Try" })).code === 401);
  check("reset is audited", (await prisma.auditLog.count({ where: { actorId: u.id, action: "account.password_reset" } })) === 1);

  console.log("\n== Expiry");
  await anon.req("POST", "/api/auth/forgot-password", { email: EMAIL });
  const t2 = tokenIn((await mailsTo(EMAIL)).at(-1));
  await prisma.authToken.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  check("expired link rejected", (await anon.req("POST", "/api/auth/reset-password", { token: t2, newPassword: "Another1Passw0rd" })).code === 400);

  console.log("\n== Email verification");
  const me = new Client();
  await me.login(EMAIL, NEW);
  check("settings shows 'Not verified'", (await me.req("GET", "/dashboard/settings")).text.includes("Not verified"));
  check("anonymous cannot resend", (await anon.req("POST", "/api/account/verify-email")).code === 401);
  const before = (await mailsTo(EMAIL)).length;
  check("resend works", (await me.req("POST", "/api/account/verify-email")).code < 300);
  const vmail = (await mailsTo(EMAIL)).at(-1);
  check("verification mail sent", (await mailsTo(EMAIL)).length === before + 1 && vmail.subject.includes("Verify"));
  const vt = tokenIn(vmail);
  check("garbage verification token rejected", (await anon.req("POST", "/api/auth/verify-email", { token: "b".repeat(64) })).code === 400);
  check("verification link works", (await anon.req("POST", "/api/auth/verify-email", { token: vt })).code < 300);
  check("email marked verified", !!(await prisma.user.findUnique({ where: { id: u.id } })).emailVerified);
  check("verification link works only once", (await anon.req("POST", "/api/auth/verify-email", { token: vt })).code === 400);
  const page = await me.req("GET", "/dashboard/settings");
  check("settings now shows 'Verified'", page.text.includes("Verified") && !page.text.includes("Not verified"));

  console.log("\n== Register sends a verification mail");
  const REG = "smoke-auth-reg@example.com";
  const old = await prisma.user.findUnique({ where: { email: REG } }); if (old) await prisma.user.delete({ where: { id: old.id } });
  const reg = await anon.req("POST", "/api/auth/register", { name: "Reg Test", email: REG, password: "Passw0rdX" });
  check("registered", reg.code === 201, String(reg.code));
  check("new account is pending its emailed sign-up code (sent at the first sign-in step)", (await prisma.user.findUnique({ where: { email: REG } }))?.signupOtpPending === true);
  await prisma.user.deleteMany({ where: { email: REG } });

  console.log("\n== Suspended users are signed out");
  const s = new Client();
  await s.login(EMAIL, NEW);
  check("active session works", (await s.req("PATCH", "/api/account/profile", { name: "Auth Test" })).code === 200);
  await prisma.user.update({ where: { id: u.id }, data: { status: "SUSPENDED" } });
  check("suspended user's session stops working immediately", (await s.req("PATCH", "/api/account/profile", { name: "Auth Test" })).code === 401);

  await cleanup(); await clearLimits(); await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); }).finally(() => prisma.$disconnect());
