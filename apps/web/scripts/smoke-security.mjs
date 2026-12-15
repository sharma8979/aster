// Phase 8 security smoke test against the running dev server (:3000).
//   node scripts/smoke-security.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  -> ${extra}` : ""}`); };
const section = (t) => console.log(`\n== ${t}`);

class Client {
  jar = new Map(); lastSetCookie = [];
  #absorb(res) { const sc = res.headers.getSetCookie?.() ?? []; this.lastSetCookie = sc; for (const c of sc) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req(method, p, body, headers = {}) {
    const h = { cookie: this.cookie, ...headers };
    if (body !== undefined && !h["content-type"]) h["content-type"] = "application/json";
    const res = await fetch(BASE + p, { method, headers: h, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    return { code: res.status, json, text, headers: res.headers };
  }
  async login(email, password) {
    const csrf = await this.req("GET", "/api/auth/csrf");
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.json.csrfToken, email, password }) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
}

// Every route.ts under src/app/api, with the HTTP methods it exports.
function discoverRoutes() {
  const root = path.resolve(new URL("../src/app/api", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const out = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (name !== "route.ts") continue;
      const src = readFileSync(full, "utf8");
      const methods = [...src.matchAll(/export (?:const|async function) (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
      const url = "/api/" + path.relative(root, path.dirname(full)).split(path.sep).join("/").replace(/\[\.\.\.[^\]]+\]/g, "x").replace(/\[[^\]]+\]/g, "x");
      for (const m of methods) out.push({ method: m, url: url.replace(/\/$/, "") });
    }
  })(root);
  return out;
}
const PUBLIC = [/^\/api\/auth\//, /^\/api\/health$/, /^\/api\/webhooks\//, /^\/api\/internal\//];

const PW = "Passw0rdX";
async function cleanup() {
  const u = await prisma.user.findMany({ where: { email: { startsWith: "smoke-sec-" } }, select: { id: true } });
  await prisma.question.deleteMany({ where: { statement: { contains: "SMOKESEC" } } });
  await prisma.auditLog.deleteMany({ where: { actorId: { in: u.map((x) => x.id) } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: "smoke-sec-" } } });
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const pat of ["rl:login:smoke-sec-*", "rl:register:*"]) for (const k of await redis.keys(pat)) await redis.del(k);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4);
  await prisma.user.create({ data: { email: "smoke-sec-student@example.com", name: "Sec S", role: "STUDENT", passwordHash: hash } });
  await prisma.user.create({ data: { email: "smoke-sec-admin@example.com", name: "Sec A", role: "ADMIN", passwordHash: hash } });
  const anon = new Client(), student = new Client(), admin = new Client();
  check("student + admin sign in", (await student.login("smoke-sec-student@example.com", PW))?.role === "STUDENT" && (await admin.login("smoke-sec-admin@example.com", PW))?.role === "ADMIN");

  section("Security headers");
  for (const p of ["/", "/login", "/api/health"]) {
    const r = await anon.req("GET", p);
    const h = r.headers;
    check(`${p}: CSP locks frames/objects/base and allows only Razorpay externally`, /frame-ancestors 'none'/.test(h.get("content-security-policy") ?? "") && /object-src 'none'/.test(h.get("content-security-policy") ?? "") && /base-uri 'self'/.test(h.get("content-security-policy") ?? "") && !/script-src[^;]*\*/.test(h.get("content-security-policy") ?? ""));
    check(`${p}: X-Frame-Options, nosniff, referrer, permissions policy`, h.get("x-frame-options") === "DENY" && h.get("x-content-type-options") === "nosniff" && !!h.get("referrer-policy") && !!h.get("permissions-policy"));
    check(`${p}: no X-Powered-By leak`, !h.get("x-powered-by"));
  }

  section("Every API route rejects anonymous callers");
  const routes = discoverRoutes().filter((r) => !PUBLIC.some((p) => p.test(r.url)));
  check(`discovered ${routes.length} protected route handlers`, routes.length >= 30);
  const open = [];
  for (const r of routes) {
    const res = await anon.req(r.method, r.url, r.method === "GET" || r.method === "DELETE" ? undefined : {});
    if (res.code !== 401) open.push(`${r.method} ${r.url} -> ${res.code}`);
  }
  check("all return 401 without a session", open.length === 0, open.join("; "));

  section("Students cannot reach admin APIs");
  const adminRoutes = discoverRoutes().filter((r) => r.url.startsWith("/api/admin/"));
  const leaks = [];
  for (const r of adminRoutes) {
    const res = await student.req(r.method, r.url, r.method === "GET" || r.method === "DELETE" ? undefined : {});
    if (res.code !== 401 && res.code !== 403) leaks.push(`${r.method} ${r.url} -> ${res.code}`);
  }
  check(`${adminRoutes.length} admin handlers all deny a student`, leaks.length === 0, leaks.join("; "));
  check("admin pages deny a student", (await student.req("GET", "/admin")).code >= 300 && (await student.req("GET", "/admin/payments")).code >= 300);

  section("Internal & webhook endpoints");
  check("sweeper without secret denied", [401, 403, 503].includes((await anon.req("POST", "/api/internal/sweep-attempts")).code));
  check("sweeper with a wrong secret denied", [401, 403].includes((await anon.req("POST", "/api/internal/sweep-attempts", undefined, { "x-cron-secret": "wrong" })).code));
  check("webhook rejects GET", (await anon.req("GET", "/api/webhooks/razorpay")).code === 405);
  check("webhook without signature is never accepted (401, or 503 if unconfigured)", [401, 503].includes((await anon.req("POST", "/api/webhooks/razorpay", "{}")).code));

  section("CSRF / origin checks");
  const evil = await admin.req("POST", "/api/admin/categories", { name: "SMOKESEC cat", slug: "smokesec-cat" }, { origin: "https://evil.example" });
  check("cross-origin POST with a valid admin cookie -> 403", evil.code === 403, String(evil.code));
  const evilDel = await admin.req("DELETE", "/api/admin/categories/x", undefined, { origin: "https://evil.example" });
  check("cross-origin DELETE -> 403", evilDel.code === 403);
  const nullOrigin = await admin.req("POST", "/api/admin/categories", {}, { origin: "null" });
  check("Origin: null -> 403", nullOrigin.code === 403);
  const same = await admin.req("POST", "/api/admin/categories", {}, { origin: BASE });
  check("same-origin POST passes the origin gate (fails later on validation, not 403)", same.code === 400, String(same.code));
  check("cross-origin GET is not blocked (reads are safe)", (await admin.req("GET", "/api/admin/categories", undefined, { origin: "https://evil.example" })).code === 200);

  section("Input handling");
  const big = await admin.req("POST", "/api/admin/questions", JSON.stringify({ statement: "x".repeat(2_000_000) }), { origin: BASE });
  check("2 MB JSON body -> 413", big.code === 413, String(big.code));
  check("malformed JSON -> 400", (await admin.req("POST", "/api/admin/questions", "{not json", { origin: BASE })).code === 400);
  check("wrong types -> 400 with validation details", (await admin.req("POST", "/api/admin/questions", { statement: 5, options: "no" }, { origin: BASE })).code === 400);
  const sqli = await admin.req("GET", "/api/admin/questions?q=" + encodeURIComponent("' OR 1=1; DROP TABLE users;--") + "&subject=%27");
  check("SQL-injection style search is just text (200, no error)", sqli.code === 200 && Array.isArray(sqli.json?.items));
  check("users table still intact after that", (await prisma.user.count()) > 0);
  check("huge page size is rejected, not honoured", (await admin.req("GET", "/api/admin/questions?pageSize=100000")).code === 400);

  section("Stored XSS is escaped");
  const payload = "SMOKESEC <script>alert(1)</script> <img src=x onerror=alert(2)>";
  const created = await admin.req("POST", "/api/admin/questions", { statement: payload, options: [{ text: "<b>one</b>", isCorrect: true }, { text: "two", isCorrect: false }], status: "APPROVED" }, { origin: BASE });
  check("question with HTML in it is accepted as data", created.code === 201, created.text);
  const page = await admin.req("GET", "/admin/questions?q=SMOKESEC");
  check("admin list renders it escaped (no live <script> / onerror element)", page.code === 200 && page.text.includes("&lt;script&gt;") && !/<script>alert\(1\)<\/script>/.test(page.text) && !/<img src=x onerror/.test(page.text));

  section("Authentication hygiene");
  const hello = await fetch(BASE + "/api/auth/csrf"); const csrf = await hello.json();
  const sc = [];
  const lr = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: hello.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email: "smoke-sec-student@example.com", password: PW }) });
  sc.push(...lr.headers.getSetCookie());
  const sessionCookie = sc.find((c) => /session-token/.test(c)) ?? "";
  check("session cookie is HttpOnly and SameSite=Lax", /HttpOnly/i.test(sessionCookie) && /SameSite=Lax/i.test(sessionCookie), sessionCookie.slice(0, 80));
  const reg = await anon.req("POST", "/api/auth/register", { name: "Sec Mass", email: "smoke-sec-mass@example.com", password: "Passw0rdX1!", role: "SUPER_ADMIN" });
  const created2 = await prisma.user.findUnique({ where: { email: "smoke-sec-mass@example.com" } });
  check("registration ignores a client-supplied role (mass assignment)", reg.code === 201 && created2?.role === "STUDENT", `${reg.code} ${created2?.role}`);
  check("password hash never returned by any user API", !/passwordHash|password_hash/.test((await admin.req("GET", "/api/admin/users")).text));
  const wrong = [];
  for (let i = 0; i < 12; i++) wrong.push((await new Client().login("smoke-sec-student@example.com", "WrongPass" + i)) === null);
  const afterBrute = await new Client().login("smoke-sec-student@example.com", PW);
  check("repeated wrong passwords get the account throttled (even the right password is refused)", wrong.every(Boolean) && afterBrute === null);

  await cleanup(); await redis.quit(); await prisma.$disconnect();
  await new Redis(process.env.REDIS_URL).keys("rl:login:smoke-sec-*").then(async (ks) => { const r = new Redis(process.env.REDIS_URL); for (const k of ks) await r.del(k); await r.quit(); });
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error("UNEXPECTED:", e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); });
