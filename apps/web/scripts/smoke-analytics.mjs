// Phase 7 smoke test: analytics pages render real numbers from stored results and stay private per student.
//   node scripts/smoke-analytics.mjs   (dev server on :3000, Postgres, Redis)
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
  jar = new Map();
  #absorb(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req(method, path) {
    const res = await fetch(BASE + path, { method, headers: { cookie: this.cookie }, redirect: "manual" });
    this.#absorb(res); return { code: res.status, text: await res.text() };
  }
  async login(email, password) {
    const csrf = JSON.parse((await this.req("GET", "/api/auth/csrf")).text);
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email, password }) });
    this.#absorb(res);
    return JSON.parse((await this.req("GET", "/api/auth/session")).text)?.user ?? null;
  }
}

const PW = "Passw0rdX", TAG = "SmokeAn";
const bucket = (key, name, attempted, correct) => ({ key, name, total: attempted, attempted, correct, incorrect: attempted - correct, score: correct * 2 - (attempted - correct) * 0.5, maxScore: attempted * 2, timeSeconds: attempted * 40 });
const ids = {};

async function cleanup() {
  const users = await prisma.user.findMany({ where: { email: { startsWith: "smoke-an-" } }, select: { id: true } });
  const uid = users.map((u) => u.id);
  await prisma.testResult.deleteMany({ where: { attempt: { userId: { in: uid } } } });
  await prisma.testAttempt.deleteMany({ where: { userId: { in: uid } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.auditLog.deleteMany({ where: { actorId: { in: uid } } });
  await prisma.user.deleteMany({ where: { id: { in: uid } } });
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of await redis.keys("rl:login:smoke-an-*")) await redis.del(k);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4), stamp = Date.now();
  for (const [k, role] of [["a", "STUDENT"], ["b", "STUDENT"], ["admin", "ADMIN"]]) ids[k] = (await prisma.user.create({ data: { email: `smoke-an-${k}@example.com`, name: `An ${k}`, role, passwordHash: hash } })).id;
  const cat = await prisma.examCategory.create({ data: { slug: `smokean-${stamp}`, name: `${TAG} Cat`, status: "PUBLISHED" } });
  const exam = await prisma.examination.create({ data: { slug: `smokean-e-${stamp}`, name: `${TAG} Exam`, categoryId: cat.id, status: "PUBLISHED" } });
  const series = await prisma.testSeries.create({ data: { examinationId: exam.id, slug: `smokean-s-${stamp}`, title: `${TAG} Series`, isFree: true, status: "PUBLISHED", publishedAt: new Date() } });
  const test = await prisma.test.create({ data: { seriesId: series.id, title: `${TAG} Test`, durationMinutes: 30, totalMarks: 40, status: "PUBLISHED", publishedAt: new Date() } });

  // Six results for student A: improving scores; Algebra weak (25%), Geometry strong (90%).
  const pcts = [30, 35, 42, 55, 62, 68];
  for (const [i, p] of pcts.entries()) {
    const at = await prisma.testAttempt.create({ data: { userId: ids.a, testId: test.id, status: "SUBMITTED", expiresAt: new Date(), submittedAt: new Date(Date.now() - (6 - i) * 86400000), startedAt: new Date(Date.now() - (6 - i) * 86400000), questionOrder: [] } });
    await prisma.testResult.create({
      data: {
        attemptId: at.id, score: p / 2.5, maxScore: 40, percentage: p, accuracy: p + 10, attempted: 20, correct: 12, incorrect: 8, unattempted: 0, timeTakenSeconds: 1200, createdAt: new Date(Date.now() - (6 - i) * 86400000),
        breakdown: { sections: [], subjects: [bucket("Maths", "Maths", 20, 10), bucket("English", "English", 10, 9)], topics: [bucket("Maths/Algebra", "Algebra", 8, 2), bucket("Maths/Geometry", "Geometry", 10, 9), bucket("English/Grammar", "Grammar", 10, 9)] },
      },
    });
  }

  const a = new Client(), b = new Client(), admin = new Client(), anon = new Client();
  check("users sign in", (await a.login("smoke-an-a@example.com", PW))?.role === "STUDENT" && !!(await b.login("smoke-an-b@example.com", PW)) && (await admin.login("smoke-an-admin@example.com", PW))?.role === "ADMIN");

  section("Student analytics");
  const pg = await a.req("GET", "/dashboard/analytics");
  check("page renders 200", pg.code === 200, String(pg.code));
  check("shows 6 tests taken and best score 68%", /Tests taken/.test(pg.text) && />6</.test(pg.text.replace(/<!-- -->/g, "")) && /68%/.test(pg.text));
  check("latest vs previous delta is +6 pts", /\+6 pts/.test(pg.text));
  check("recommends revising Algebra with real numbers (25% of 48)", /Revise Algebra/.test(pg.text) && /25%/.test(pg.text) && /48 questions/.test(pg.text));
  check("flags the improving trend", /You are improving/.test(pg.text));
  check("Geometry listed as a strong topic", /Geometry/.test(pg.text) && /Strong topics/.test(pg.text));
  check("charts have accessible labels + table fallback", /Line chart of score and accuracy/.test(pg.text) && /View as table/.test(pg.text));
  check("anonymous is redirected", (await anon.req("GET", "/dashboard/analytics")).code >= 300);

  section("Privacy");
  const pb = await b.req("GET", "/dashboard/analytics");
  check("a student with no results sees the empty state, not A's data", pb.code === 200 && /No results to analyse yet/.test(pb.text) && !/Algebra/.test(pb.text));
  check("student cannot open admin analytics", (await a.req("GET", "/admin/analytics")).code !== 200);

  section("Admin analytics");
  const ad = await admin.req("GET", "/admin/analytics");
  check("admin analytics renders 200 with charts and tables, without revenue", ad.code === 200 && /Test attempts per day/.test(ad.text) && /Hardest questions/.test(ad.text) && !/Revenue per day/.test(ad.text), String(ad.code)); // plain admins must not see revenue
  check("the seeded test appears in most-attempted tests", /SmokeAn Test/.test(ad.text));

  await cleanup(); await redis.quit(); await prisma.$disconnect();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error("UNEXPECTED:", e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); });
