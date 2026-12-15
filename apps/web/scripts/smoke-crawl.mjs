// Opens every page of the app as visitor / student / admin / super admin and checks that
//   - nothing answers 5xx or renders an error page,
//   - the roles that should get the page get it (200), and the others are redirected or refused.
// It also fails if a page exists on disk that this list does not know about, so new pages cannot slip through untested.
//   node scripts/smoke-crawl.mjs   (dev server on :3000, Postgres, Redis)
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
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
    return { code: res.status, text, json, location: res.headers.get("location") };
  }
  async login(email, password) {
    const csrf = (await this.req("GET", "/api/auth/csrf")).json;
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email, password }) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
}

const PW = "Passw0rdX", TAG = "SmokeCrawl";
const BROKEN = /Application error|Internal Server Error|Unhandled Runtime Error|This page couldn.t load|digest:/;

async function cleanup() {
  const users = await prisma.user.findMany({ where: { email: { startsWith: "smoke-cr-" } }, select: { id: true } });
  const uid = users.map((u) => u.id);
  await prisma.testAttempt.deleteMany({ where: { userId: { in: uid } } });
  await prisma.payment.deleteMany({ where: { purchase: { userId: { in: uid } } } });
  await prisma.purchase.deleteMany({ where: { userId: { in: uid } } });
  await prisma.testQuestion.deleteMany({ where: { test: { title: { startsWith: TAG } } } });
  await prisma.testSection.deleteMany({ where: { test: { title: { startsWith: TAG } } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.question.deleteMany({ where: { subject: TAG } });
  await prisma.document.deleteMany({ where: { fileName: { startsWith: TAG } } });
  await prisma.auditLog.deleteMany({ where: { actorId: { in: uid } } });
  await prisma.user.deleteMany({ where: { id: { in: uid } } });
}

/** Page routes that exist on disk, as URL patterns like /admin/series/[id]. */
function pagesOnDisk() {
  const root = fileURLToPath(new URL("../src/app", import.meta.url));
  const out = [];
  (function walk(dir) {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f === "page.tsx") {
        const segs = relative(root, dir).split(sep).filter((s) => s && !/^\(.*\)$/.test(s));
        out.push("/" + segs.join("/"));
      }
    }
  })(root);
  return out.map((p) => (p === "/" ? "/" : p.replace(/\/$/, ""))).sort();
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of await redis.keys("rl:*smoke-cr-*")) await redis.del(k);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4), stamp = Date.now();
  const user = {};
  for (const [k, role] of [["student", "STUDENT"], ["admin", "ADMIN"], ["super", "SUPER_ADMIN"]]) user[k] = await prisma.user.create({ data: { email: `smoke-cr-${k}@example.com`, name: `Cr ${k}`, role, passwordHash: hash } });

  const cat = await prisma.examCategory.create({ data: { slug: `smokecr-${stamp}`, name: `${TAG} Cat`, status: "PUBLISHED" } });
  const exam = await prisma.examination.create({ data: { slug: `smokecr-e-${stamp}`, name: `${TAG} Exam`, categoryId: cat.id, status: "PUBLISHED" } });
  const series = await prisma.testSeries.create({ data: { examinationId: exam.id, slug: `smokecr-s-${stamp}`, title: `${TAG} Series`, status: "PUBLISHED", publishedAt: new Date(), isFree: true } });
  const q = await prisma.question.create({ data: { type: "SINGLE_MCQ", statement: `${TAG} question?`, subject: TAG, status: "APPROVED", contentHash: `smokecr-${stamp}`, options: { create: ["A", "B"].map((l, i) => ({ label: l, text: `o${l}`, isCorrect: i === 0, sortOrder: i })) } } });
  const test = await prisma.test.create({ data: { seriesId: series.id, title: `${TAG} Test`, durationMinutes: 10, totalMarks: 1, defaultMarks: 1, status: "PUBLISHED", publishedAt: new Date(), sections: { create: [{ name: "S", sortOrder: 0 }] } }, include: { sections: true } });
  await prisma.testQuestion.create({ data: { testId: test.id, sectionId: test.sections[0].id, questionId: q.id, sortOrder: 1, marks: 1, negativeMarks: 0 } });
  const purchase = await prisma.purchase.create({ data: { userId: user.student.id, seriesId: series.id, amountPaise: 10000, status: "COMPLETED", receiptNo: `SMOKE-${stamp}` } });
  await prisma.payment.create({ data: { purchaseId: purchase.id, amountPaise: 10000, status: "CAPTURED", razorpayOrderId: `order_smokecr_${stamp}`, razorpayPaymentId: `pay_smokecr_${stamp}` } });

  const visitor = new Client(), student = new Client(), admin = new Client(), sup = new Client();
  check("users sign in", !!(await student.login("smoke-cr-student@example.com", PW)) && !!(await admin.login("smoke-cr-admin@example.com", PW)) && !!(await sup.login("smoke-cr-super@example.com", PW)));
  const started = await student.req("POST", `/api/tests/${test.id}/attempts`);
  const attemptId = started.json?.attemptId ?? started.json?.id;
  check("student can start a test (for the attempt page)", started.code < 300 && !!attemptId, started.text.slice(0, 100));
  const doc = await prisma.document.findFirst({ where: { fileName: { startsWith: TAG } } }) ?? await prisma.document.findFirst({ orderBy: { createdAt: "desc" } });

  // [pattern, concrete url, who gets 200]. Everyone else must be redirected / refused, never a 5xx.
  const ALL = ["visitor", "student", "admin", "super"], STAFF = ["admin", "super"];
  const pages = [
    ["/", "/", ALL], ["/login", "/login", ALL], ["/register", "/register", ALL], ["/forgot-password", "/forgot-password", ALL], ["/reset-password", "/reset-password?token=x", ALL], ["/verify-email", "/verify-email?token=x", ALL], ["/exams", "/exams", ALL], ["/exams?q=smoke", "/exams?q=smoke", ALL],
    ["/exams/[category]", `/exams/${cat.slug}`, ALL], ["/series/[slug]", `/series/${series.slug}`, ALL], ["/pricing", "/pricing", ALL],
    ["/dashboard", "/dashboard", ["student"]], ["/dashboard/purchases", "/dashboard/purchases", ["student", "admin", "super"]], ["/dashboard/analytics", "/dashboard/analytics", ["student", "admin", "super"]],
    ["/dashboard/settings", "/dashboard/settings", ["student", "admin", "super"]], ["/receipts/[id]", `/receipts/${purchase.id}`, ["student", "admin", "super"]],
    ["/tests/[id]/instructions", `/tests/${test.id}/instructions`, ["student", "admin", "super"]], ["/attempt/[id]", `/attempt/${attemptId}`, ["student"]],
    ["/admin", "/admin", STAFF], ["/admin/new", "/admin/new", STAFF], ["/admin/new?goal=exam", "/admin/new?goal=exam", STAFF], ["/admin/new?goal=series", "/admin/new?goal=series", STAFF],
    ["/admin/exams", "/admin/exams", STAFF], ["/admin/series", "/admin/series", STAFF], ["/admin/series?status=DRAFT&q=x", "/admin/series?status=DRAFT&q=x", STAFF], ["/admin/series/[id]", `/admin/series/${series.id}`, STAFF],
    ["/admin/tests", "/admin/tests", STAFF], ["/admin/tests?status=PUBLISHED", "/admin/tests?status=PUBLISHED", STAFF], ["/admin/tests/[id]", `/admin/tests/${test.id}`, STAFF],
    ["/admin/questions", "/admin/questions", STAFF], ["/admin/questions?status=APPROVED&q=x&subject=y", "/admin/questions?status=APPROVED&q=x&subject=y", STAFF],
    ["/admin/documents", "/admin/documents", STAFF], ...(doc ? [["/admin/documents/[id]", `/admin/documents/${doc.id}`, STAFF]] : []),
    ["/admin/analytics", "/admin/analytics", STAFF], ["/admin/users", "/admin/users", STAFF], ["/admin/users?q=smoke&role=STUDENT", "/admin/users?q=smoke&role=STUDENT", STAFF],
    ["/admin/plans", "/admin/plans", STAFF], ["/admin/audit", "/admin/audit", STAFF], ["/admin/audit?page=2", "/admin/audit?page=2", STAFF],
    ["/admin/payments", "/admin/payments", ["super"]], ["/admin/payments?status=CAPTURED", "/admin/payments?status=CAPTURED", ["super"]],
  ];
  const clients = { visitor, student, admin, super: sup };

  const crawl = async (pattern, url, allowed) => {
    const bad = [];
    for (const [who, c] of Object.entries(clients)) {
      const r = await c.req("GET", url);
      const should200 = allowed.includes(who);
      const authPage = ["/login", "/register"].includes(url);
      const okStatus = should200 ? (r.code === 200 || (authPage && r.code < 400)) : (r.code >= 300 && r.code < 500) || (r.code === 200 && authPage);
      if (r.code >= 500 || BROKEN.test(r.text)) bad.push(`${who}: ${r.code} server error`);
      else if (!okStatus) bad.push(`${who}: got ${r.code}, expected ${should200 ? "200" : "redirect/refusal"}`);
    }
    check(pattern, bad.length === 0, bad.join("; "));
  };

  console.log("\n== Every page, every role");
  for (const [pattern, url, allowed] of pages) await crawl(pattern, url, allowed);

  // The result page needs a submitted attempt, so it is checked after the others (submitting redirects /attempt/[id]).
  const sub = await student.req("POST", `/api/attempts/${attemptId}/submit`);
  check("student can submit the attempt", sub.code < 300, sub.text.slice(0, 100));
  pages.push(["/attempt/[id]/result", `/attempt/${attemptId}/result`, ["student"]]);
  await crawl("/attempt/[id]/result", `/attempt/${attemptId}/result`, ["student"]);

  console.log("\n== Coverage");
  const known = new Set(pages.map(([p]) => p.split("?")[0]));
  const missing = pagesOnDisk().filter((p) => !known.has(p));
  check("every page route on disk is in this crawl", missing.length === 0, `not covered: ${missing.join(", ")}`);

  console.log("\n== Admin list APIs (as admin)");
  for (const url of ["/api/admin/categories", "/api/admin/examinations", "/api/admin/series", "/api/admin/tests", "/api/admin/questions", "/api/admin/users", "/api/admin/plans", "/api/admin/documents", `/api/admin/series/${series.id}`, `/api/admin/tests/${test.id}`]) {
    const r = await admin.req("GET", url);
    check(`GET ${url}`, r.code === 200 && !!r.json, String(r.code));
  }
  check("GET /api/health", (await visitor.req("GET", "/api/health")).json?.db === "up");

  await cleanup();
  await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exitCode = 1; }).finally(() => prisma.$disconnect());
