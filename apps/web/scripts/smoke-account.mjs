// Student settings smoke test: profile edit and password change.
//   node scripts/smoke-account.mjs   (dev server on :3000, Postgres, Redis)
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  -> ${extra}` : ""}`); };

class Client {
  jar = new Map();
  #absorb(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req(method, path, body) {
    const headers = { cookie: this.cookie, origin: BASE };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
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

const EMAIL = "smoke-acct@example.com", OLD = "Passw0rdX", NEW = "N3wPassw0rd";
async function cleanup() {
  const u = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (u) { await prisma.auditLog.deleteMany({ where: { actorId: u.id } }); await prisma.user.delete({ where: { id: u.id } }); }
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of [...await redis.keys("rl:*smoke-acct*"), ...await redis.keys("api:*:password")]) await redis.del(k);
  await cleanup();
  const u = await prisma.user.create({ data: { email: EMAIL, name: "Acct Test", role: "STUDENT", passwordHash: await bcrypt.hash(OLD, 4) } });
  for (const k of await redis.keys(`rl:*${u.id}*`)) await redis.del(k);
  const me = new Client(), anon = new Client();
  check("student signs in", (await me.login(EMAIL, OLD))?.role === "STUDENT");

  const page = await me.req("GET", "/dashboard/settings");
  check("settings page renders with profile and password forms", page.code === 200 && page.text.includes("Save profile") && page.text.includes("Change password") && page.text.includes(EMAIL), String(page.code));
  check("settings page has the theme picker", page.text.includes("Appearance") && page.text.includes("Dark") && page.text.includes("System") && page.text.includes("tm-theme"));
  check("page never contains the password hash", !/\$2[aby]\$\d\d\$/.test(page.text));
  const dash = await me.req("GET", "/dashboard");
  check("sidebar Settings link is live (not 'soon')", dash.text.includes('href="/dashboard/settings"'));
  // Browsing the catalogue keeps the student sidebar; visitors get the public header.
  const sample = await prisma.testSeries.findFirst({ where: { status: "PUBLISHED", examination: { status: "PUBLISHED", category: { status: "PUBLISHED" } } }, select: { slug: true, examination: { select: { category: { select: { slug: true } } } } } });
  const browse = [["/exams"], ["/pricing"], ...(sample ? [[`/series/${sample.slug}`], [`/exams/${sample.examination.category.slug}`]] : [])];
  for (const [p] of browse) {
    const sr = await me.req("GET", p), pr = await anon.req("GET", p);
    check(`student keeps the sidebar on ${p.replace(/\/[^/]+$/, (m) => (p.startsWith("/series") || p.startsWith("/exams/") ? "/…" : m))}`, sr.code === 200 && sr.text.includes("My purchases") && sr.text.includes("Browse exams") && !sr.text.includes("Get started"), String(sr.code));
    check(`visitor still sees the public header on ${p.startsWith("/series") ? "/series/…" : p.startsWith("/exams/") ? "/exams/…" : p}`, pr.code === 200 && pr.text.includes("Get started") && !pr.text.includes("My purchases"), String(pr.code));
  }
  const ex = await me.req("GET", "/exams");
  check("Browse exams is highlighted as the current page", /aria-current="page"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Browse exams/.test(ex.text));
  check("anonymous is redirected from settings", (await anon.req("GET", "/dashboard/settings")).code >= 300);
  check("anonymous API calls are 401", (await anon.req("PATCH", "/api/account/profile", { name: "x y" })).code === 401 && (await anon.req("POST", "/api/account/password", {})).code === 401);

  check("short name rejected", (await me.req("PATCH", "/api/account/profile", { name: "A" })).code === 400);
  check("bad phone rejected", (await me.req("PATCH", "/api/account/profile", { name: "Acct Test", phone: "abc" })).code === 400);
  const ok = await me.req("PATCH", "/api/account/profile", { name: "Renamed Student", phone: "+91 98765 43210" });
  check("profile saved", ok.code === 200 && ok.json?.name === "Renamed Student", String(ok.code));
  const row = await prisma.user.findUnique({ where: { id: u.id } });
  check("stored name and phone", row.name === "Renamed Student" && row.phone === "+91 98765 43210");
  check("role cannot be changed through the profile API", (await me.req("PATCH", "/api/account/profile", { name: "Renamed Student", role: "SUPER_ADMIN" })).code === 200 && (await prisma.user.findUnique({ where: { id: u.id } })).role === "STUDENT");

  check("wrong current password rejected", (await me.req("POST", "/api/account/password", { currentPassword: "Wrong1234", newPassword: NEW })).code === 400);
  check("weak new password rejected", (await me.req("POST", "/api/account/password", { currentPassword: OLD, newPassword: "short" })).code === 400);
  check("same password rejected", (await me.req("POST", "/api/account/password", { currentPassword: OLD, newPassword: OLD })).code === 400);
  const ch = await me.req("POST", "/api/account/password", { currentPassword: OLD, newPassword: NEW });
  check("password changed", ch.code < 300, `${ch.code} ${ch.text.slice(0, 100)}`);
  check("old password no longer works, new one does", !(await new Client().login(EMAIL, OLD)) && (await new Client().login(EMAIL, NEW))?.role === "STUDENT");
  check("change is audited without secrets", (await prisma.auditLog.count({ where: { actorId: u.id, action: "account.password_change" } })) === 1);
  check("the session used before the change is signed out", (await me.req("GET", "/api/auth/session")).json?.user === undefined || (await me.req("GET", "/api/account/profile")).code === 401 || (await me.req("PATCH", "/api/account/profile", { name: "Still Here" })).code === 401);
  const me2 = new Client(); await me2.login(EMAIL, NEW);
  let throttled = false;
  for (let i = 0; i < 8 && !throttled; i++) throttled = (await me2.req("POST", "/api/account/password", { currentPassword: "Wrong1234", newPassword: OLD })).code === 429;
  check("password endpoint is rate limited", throttled);

  await cleanup();
  for (const k of await redis.keys("api:*:password")) await redis.del(k);
  await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); }).finally(() => prisma.$disconnect());
