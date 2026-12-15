// Two-factor authentication smoke test: setup, sign-in with a code, replay protection, recovery codes, disable, admin reset.
//   node scripts/smoke-2fa.mjs   (dev server on :3000, Postgres, Redis)
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";
import { createHmac } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  -> ${extra}` : ""}`); };

// ---- tiny TOTP for the test (independent of the app's implementation) ----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32dec(s) { let bits = 0, v = 0; const out = []; for (const ch of s.replace(/=+$/, "")) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
function totp(secret, stepOffset = 0) {
  const counter = Math.floor(Date.now() / 30000) + stepOffset;
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", b32dec(secret)).update(msg).digest(); const o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, "0");
}

// The sign-in screen calls the loginAction server action; find its id in Next's manifest (dev: .next/dev/server, prod: .next/server).
function loginActionId() {
  for (const p of [".next/dev/server/server-reference-manifest.json", ".next/server/server-reference-manifest.json"]) {
    if (!existsSync(p)) continue;
    const node = JSON.parse(readFileSync(p, "utf8")).node ?? {};
    for (const [id, v] of Object.entries(node)) if (id.startsWith("40") && Object.keys(v.workers ?? {}).some((w) => w.includes("(auth)/login/page"))) return id;
  }
  return null;
}
async function loginViaAction(id, email, password, code) {
  const res = await fetch(BASE + "/login", { method: "POST", redirect: "manual", headers: { "next-action": id, "content-type": "text/plain;charset=UTF-8", origin: BASE, accept: "text/x-component" }, body: JSON.stringify([{ email, password, ...(code ? { code } : {}) }]) });
  return { code: res.status, text: await res.text(), cookies: res.headers.getSetCookie?.() ?? [] };
}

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

const EMAIL = "smoke-2fa@example.com", PW = "Passw0rdX";
async function cleanup() {
  const u = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (u) { await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: u.id }, { entityId: u.id }] } }); await prisma.user.delete({ where: { id: u.id } }); }
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  const clearLimits = async () => { for (const p of ["*smoke-2fa*", "*2fa*", "*login*"]) for (const k of await redis.keys(p)) await redis.del(k); };
  await clearLimits(); await cleanup();
  const u = await prisma.user.create({ data: { email: EMAIL, name: "TwoFA Test", role: "STUDENT", passwordHash: await bcrypt.hash(PW, 4) } });
  await clearLimits();
  const me = new Client(), anon = new Client();
  check("student signs in (2FA off)", (await me.login(EMAIL, PW))?.role === "STUDENT");

  console.log("\n== Settings and access");
  const page = await me.req("GET", "/dashboard/settings");
  check("settings has the Two-factor section", page.text.includes("Two-factor authentication") && page.text.includes("Turn on two-factor"));
  for (const [m, p] of [["POST", "/api/account/2fa/setup"], ["POST", "/api/account/2fa/enable"], ["POST", "/api/account/2fa/disable"], ["POST", "/api/account/2fa/recovery"]]) check(`anonymous ${p} is 401`, (await anon.req(m, p, {})).code === 401);

  console.log("\n== Setup");
  check("wrong password cannot start setup", (await me.req("POST", "/api/account/2fa/setup", { password: "Wrong1234" })).code === 400);
  check("enable without setup is rejected", (await me.req("POST", "/api/account/2fa/enable", { code: "123456" })).code === 400);
  const st = await me.req("POST", "/api/account/2fa/setup", { password: PW });
  const secret = st.json?.secret;
  check("setup returns a secret and an otpauth link", st.code < 300 && /^[A-Z2-7]{32}$/.test(secret ?? "") && st.json.otpauthUri.startsWith("otpauth://totp/"), st.text.slice(0, 120));
  const row0 = await prisma.user.findUnique({ where: { id: u.id } });
  check("secret is stored encrypted (not in clear)", !!row0.twoFactorSecret && !row0.twoFactorSecret.includes(secret));
  check("not enabled until a code is confirmed", row0.twoFactorEnabled === false);
  check("sign-in still needs no code at this point", !!(await new Client().login(EMAIL, PW)));
  check("wrong code does not enable", (await me.req("POST", "/api/account/2fa/enable", { code: "000000" })).code === 400);
  const en = await me.req("POST", "/api/account/2fa/enable", { code: totp(secret) });
  const recovery = en.json?.recoveryCodes ?? [];
  check("correct code enables and returns 10 recovery codes", en.code < 300 && recovery.length === 10 && recovery.every((c) => /^[a-z0-9]{5}-[a-z0-9]{5}$/.test(c)), en.text.slice(0, 120));
  const row1 = await prisma.user.findUnique({ where: { id: u.id } });
  check("recovery codes are stored hashed", row1.twoFactorRecovery.length === 10 && row1.twoFactorRecovery.every((h) => /^[a-f0-9]{64}$/.test(h)));
  check("enabling twice is rejected", (await me.req("POST", "/api/account/2fa/setup", { password: PW })).code === 409);
  check("settings now says two-factor is on", (await me.req("GET", "/dashboard/settings")).text.includes("recovery code"));

  console.log("\n== Sign-in screen (server action)");
  const aid = loginActionId();
  if (!aid) console.log("  skip  loginAction id not found in the build manifest");
  else {
    const noCode = await loginViaAction(aid, EMAIL, PW);
    check("correct password without a code asks for the code (no sign-in yet)", noCode.text.includes("needsCode") && !noCode.cookies.some((c) => c.includes("session-token")), noCode.text.slice(0, 160));
    const wrongPw = await loginViaAction(aid, EMAIL, "Wrong1234");
    check("wrong password gets the generic error, not a code prompt", wrongPw.text.includes("Invalid email or password") && !wrongPw.text.includes("needsCode"));
    const badCode = await loginViaAction(aid, EMAIL, PW, "000000");
    check("wrong code is refused with a clear message and no session", badCode.text.includes("not right") && !badCode.cookies.some((c) => c.includes("session-token")), badCode.text.slice(0, 160));
    const plain = "smoke-2fa-plain@example.com";
    await prisma.user.deleteMany({ where: { email: plain } });
    await prisma.user.create({ data: { email: plain, name: "Plain", role: "STUDENT", passwordHash: await bcrypt.hash(PW, 4) } });
    const ok = await loginViaAction(aid, plain, PW);
    check("account without two-factor signs in directly (no code asked)", !ok.text.includes("needsCode") && ok.cookies.some((c) => c.includes("session-token")), ok.text.slice(0, 160));
    await prisma.user.deleteMany({ where: { email: plain } });
    await clearLimits();
  }

  console.log("\n== Sign in");
  check("password alone no longer signs in", !(await new Client().login(EMAIL, PW)));
  check("password + wrong code is refused", !(await new Client().login(EMAIL, PW, "000000")));
  check("wrong password + right code is refused", !(await new Client().login(EMAIL, "Wrong1234", totp(secret, 1))));
  check("code from the same 30 s step used at setup is rejected (replay)", !(await new Client().login(EMAIL, PW, totp(secret))));
  const next = totp(secret, 1);
  check("password + a fresh code signs in", (await new Client().login(EMAIL, PW, next))?.role === "STUDENT");
  check("the same code cannot be used again", !(await new Client().login(EMAIL, PW, next)));

  await clearLimits();
  console.log("\n== Recovery codes");
  check("a recovery code signs in", (await new Client().login(EMAIL, PW, recovery[0]))?.role === "STUDENT");
  check("a recovery code works only once", !(await new Client().login(EMAIL, PW, recovery[0])));
  check("recovery codes are case-insensitive", (await new Client().login(EMAIL, PW, recovery[1].toUpperCase()))?.role === "STUDENT");
  check("eight recovery codes left after using two", (await prisma.user.findUnique({ where: { id: u.id } })).twoFactorRecovery.length === 8);
  const sess = new Client(); await sess.login(EMAIL, PW, recovery[2]);

  await clearLimits();
  console.log("\n== Manage");
  check("disable needs the password", (await sess.req("POST", "/api/account/2fa/disable", { password: "Wrong1234", code: recovery[3] })).code === 400);
  check("disable needs a valid code", (await sess.req("POST", "/api/account/2fa/disable", { password: PW, code: "000000" })).code === 400);
  const regen = await sess.req("POST", "/api/account/2fa/recovery", { password: PW, code: recovery[3] });
  check("new recovery codes can be generated", regen.code < 300 && regen.json?.recoveryCodes?.length === 10, regen.text.slice(0, 100));
  check("old recovery codes stop working", !(await new Client().login(EMAIL, PW, recovery[4])));
  const fresh = regen.json.recoveryCodes;

  console.log("\n== Brute force");
  await clearLimits();
  for (let i = 0; i < 10; i++) await new Client().login(EMAIL, PW, String(100000 + i));
  const blocked = Number(await redis.get((await redis.keys("*2fa-code*"))[0] ?? "none")) > 8;
  check("wrong codes are rate limited", blocked);
  check("even a valid recovery code is refused while limited", !(await new Client().login(EMAIL, PW, fresh[0])));
  await clearLimits();

  console.log("\n== Admin reset");
  const admin = new Client();
  check("super admin signs in", (await admin.login(process.env.SEED_SUPER_ADMIN_EMAIL, process.env.SEED_SUPER_ADMIN_PASSWORD))?.role === "SUPER_ADMIN");
  check("users page shows the 2FA badge", (await admin.req("GET", "/admin/users?q=smoke-2fa")).text.includes("Reset 2FA"));
  const plainAdminEmail = "smoke-2fa-admin@example.com";
  await prisma.user.deleteMany({ where: { email: plainAdminEmail } });
  const pa = await prisma.user.create({ data: { email: plainAdminEmail, name: "Plain Admin", role: "ADMIN", passwordHash: await bcrypt.hash(PW, 4) } });
  const adm = new Client(); await adm.login(plainAdminEmail, PW);
  check("a plain admin cannot reset two-factor", (await adm.req("POST", `/api/admin/users/${u.id}/2fa-reset`)).code >= 401);
  check("a student cannot reset two-factor", (await sess.req("POST", `/api/admin/users/${u.id}/2fa-reset`)).code >= 401);
  const rs = await admin.req("POST", `/api/admin/users/${u.id}/2fa-reset`);
  check("super admin resets it", rs.code < 300, `${rs.code} ${rs.text.slice(0, 100)}`);
  const row2 = await prisma.user.findUnique({ where: { id: u.id } });
  check("two-factor data is cleared", !row2.twoFactorEnabled && !row2.twoFactorSecret && row2.twoFactorRecovery.length === 0);
  check("reset is audited", (await prisma.auditLog.count({ where: { action: "admin.2fa_reset", entityId: u.id } })) === 1);
  check("the user's open session is signed out", (await sess.req("PATCH", "/api/account/profile", { name: "Still Here" })).code === 401);
  check("user signs in with the password only again", (await new Client().login(EMAIL, PW))?.role === "STUDENT");
  await prisma.auditLog.deleteMany({ where: { actorId: pa.id } }); await prisma.user.delete({ where: { id: pa.id } });

  console.log("\n== Turn off");
  const me3 = new Client(); await me3.login(EMAIL, PW);
  const s3 = (await me3.req("POST", "/api/account/2fa/setup", { password: PW })).json.secret;
  const e3 = await me3.req("POST", "/api/account/2fa/enable", { code: totp(s3) });
  check("enabled again", e3.code < 300);
  const off = await me3.req("POST", "/api/account/2fa/disable", { password: PW, code: e3.json.recoveryCodes[0] });
  check("turned off with password + recovery code", off.code < 300, `${off.code} ${off.text.slice(0, 100)}`);
  check("sign-in is password-only again", (await new Client().login(EMAIL, PW))?.role === "STUDENT");

  await cleanup(); await clearLimits(); await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); }).finally(() => prisma.$disconnect());
