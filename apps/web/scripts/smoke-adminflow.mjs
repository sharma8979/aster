// Admin content-flow smoke test: guided create pages, visibility checklist, question filters/paging,
// test ordering and publishing a series end to end.
//   node scripts/smoke-adminflow.mjs   (dev server on :3000, Postgres, Redis)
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
  async req(method, path, body) {
    const headers = { cookie: this.cookie, origin: BASE };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { /* html */ }
    return { code: res.status, text, json };
  }
  async login(email, password) {
    const csrf = (await this.req("GET", "/api/auth/csrf")).json;
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email, password }) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
}

const PW = "Passw0rdX", TAG = "SmokeFlow";

async function cleanup() {
  const tests = await prisma.test.findMany({ where: { title: { startsWith: TAG } }, select: { id: true } });
  await prisma.testQuestion.deleteMany({ where: { testId: { in: tests.map((t) => t.id) } } });
  await prisma.testSection.deleteMany({ where: { testId: { in: tests.map((t) => t.id) } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: TAG } } });
  const qs = await prisma.question.findMany({ where: { subject: TAG }, select: { id: true } });
  await prisma.question.deleteMany({ where: { id: { in: qs.map((q) => q.id) } } });
  const users = await prisma.user.findMany({ where: { email: { startsWith: "smoke-fl-" } }, select: { id: true } });
  await prisma.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of await redis.keys("rl:*smoke-fl-*")) await redis.del(k);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4);
  for (const [k, role] of [["admin", "ADMIN"], ["student", "STUDENT"]]) await prisma.user.create({ data: { email: `smoke-fl-${k}@example.com`, name: `Fl ${k}`, role, passwordHash: hash } });
  const admin = new Client(), student = new Client(), anon = new Client();
  check("admin signs in", (await admin.login("smoke-fl-admin@example.com", PW))?.role === "ADMIN");
  check("student signs in", (await student.login("smoke-fl-student@example.com", PW))?.role === "STUDENT");

  section("Pages");
  for (const [path, needle] of [["/admin/new", "What do you want to create"], ["/admin/new?goal=exam", "Examination name"], ["/admin/new?goal=series", "Series title"], ["/admin/tests", "Every test across all series"], ["/admin/exams", "Guided setup"], ["/admin/series", "Test series"]]) {
    const r = await admin.req("GET", path);
    check(`admin can open ${path}`, r.code === 200 && r.text.includes(needle), String(r.code));
  }
  const home = await admin.req("GET", "/admin");
  check("sidebar links to Create and Tests", home.text.includes('href="/admin/new"') && home.text.includes('href="/admin/tests"'));
  check("student cannot open /admin/new or /admin/tests", (await student.req("GET", "/admin/new")).code !== 200 && (await student.req("GET", "/admin/tests")).code !== 200);

  section("Create chain (what the wizard does)");
  const cat = await admin.req("POST", "/api/admin/categories", { name: `${TAG} Cat`, status: "DRAFT" });
  const exam = await admin.req("POST", "/api/admin/examinations", { categoryId: cat.json?.id, name: `${TAG} Exam`, status: "DRAFT" });
  const series = await admin.req("POST", "/api/admin/series", { examinationId: exam.json?.id, title: `${TAG} Series`, isFree: true, pricePaise: 0, difficulty: "MEDIUM" });
  check("category, exam and series created", cat.code === 201 || cat.code === 200, `${cat.code}/${exam.code}/${series.code}`);
  check("exam and series created", !!exam.json?.id && !!series.json?.id, `${exam.code}/${series.code}`);
  const mk = (n) => admin.req("POST", "/api/admin/tests", { seriesId: series.json.id, title: `${TAG} Test ${n}`, durationMinutes: 20, defaultMarks: 1, defaultNegative: 0.25, shuffleQuestions: false, shuffleOptions: false, isFreePreview: false });
  const t1 = await mk(1), t2 = await mk(2), t3 = await mk(3);
  check("three tests created", [t1, t2, t3].every((t) => !!t.json?.id), [t1.code, t2.code, t3.code].join("/"));
  const orders = (await prisma.test.findMany({ where: { seriesId: series.json.id }, orderBy: { createdAt: "asc" }, select: { sortOrder: true } })).map((t) => t.sortOrder);
  check("new tests get increasing sort orders (1,2,3)", orders.join() === "1,2,3", orders.join());

  section("Visibility checklist");
  let page = await admin.req("GET", `/admin/series/${series.json.id}`);
  check("checklist says not visible and offers fixes", page.text.includes("Not visible to students yet") && page.text.includes("Publish examination") && page.text.includes("Publish category"));
  check("tests table has move buttons", page.text.includes("Move test up"));

  section("Question bank filters and paging");
  for (let i = 1; i <= 6; i++) {
    const r = await admin.req("POST", "/api/admin/questions", { type: "SINGLE_MCQ", statement: `${TAG} question ${i} unique ${Date.now()}-${i}`, subject: TAG, difficulty: i <= 4 ? "EASY" : "HARD", options: [{ text: "right", isCorrect: true }, { text: "wrong", isCorrect: false }, { text: "wrong 2", isCorrect: false }] });
    if (r.code >= 300) check(`question ${i} created`, false, `${r.code} ${r.text.slice(0, 120)}`);
  }
  const easy = await admin.req("GET", `/api/admin/questions?status=APPROVED&subject=${TAG}&difficulty=EASY&pageSize=2&page=1`);
  check("difficulty + subject filter", easy.json?.total === 4 && easy.json?.items?.length === 2 && easy.json?.totalPages === 2, JSON.stringify(easy.json && { t: easy.json.total, n: easy.json.items?.length, p: easy.json.totalPages }));
  const easy2 = await admin.req("GET", `/api/admin/questions?status=APPROVED&subject=${TAG}&difficulty=EASY&pageSize=2&page=2`);
  check("second page returns the rest", easy2.json?.items?.length === 2 && easy2.json.items.every((q) => !easy.json.items.some((x) => x.id === q.id)));

  section("Build and publish");
  const all = await admin.req("GET", `/api/admin/questions?status=APPROVED&subject=${TAG}&pageSize=10`);
  const struct = await admin.req("PUT", `/api/admin/tests/${t1.json.id}/structure`, { sections: [{ name: "Part A" }], questions: all.json.items.map((q) => ({ questionId: q.id, sectionIndex: 0, marks: 1, negativeMarks: 0.25 })) });
  check("structure saved", struct.code === 200, `${struct.code} ${struct.text.slice(0, 120)}`);
  const badNeg = await admin.req("PUT", `/api/admin/tests/${t2.json.id}/structure`, { sections: [{ name: "A" }], questions: [{ questionId: all.json.items[0].id, sectionIndex: 0, marks: 1, negativeMarks: 5 }] });
  const pubBad = badNeg.code === 200 ? await admin.req("POST", `/api/admin/tests/${t2.json.id}/publish`) : badNeg;
  check("negative marks above marks cannot be published", pubBad.code >= 400);
  check("series cannot be published before a test is", (await admin.req("PATCH", `/api/admin/series/${series.json.id}`, { status: "PUBLISHED" })).code === 409);
  { const p = await admin.req("POST", `/api/admin/tests/${t1.json.id}/publish`); check("test publishes", p.code < 300, String(p.code)); }
  check("series publishes", (await admin.req("PATCH", `/api/admin/series/${series.json.id}`, { status: "PUBLISHED" })).code === 200);
  const slug = (await prisma.testSeries.findUnique({ where: { id: series.json.id } })).slug;
  check("hidden from students while exam/category are drafts", (await anon.req("GET", `/series/${slug}`)).code === 404);
  page = await admin.req("GET", `/admin/series/${series.json.id}`);
  check("checklist still flags the unpublished parents", page.text.includes("Not visible to students yet"));
  check("publish exam", (await admin.req("PATCH", `/api/admin/examinations/${exam.json.id}`, { status: "PUBLISHED" })).code === 200);
  check("publish category", (await admin.req("PATCH", `/api/admin/categories/${cat.json.id}`, { status: "PUBLISHED" })).code === 200);
  page = await admin.req("GET", `/admin/series/${series.json.id}`);
  check("checklist turns green", page.text.includes("Live: students can see and open this series."));
  check("series is now public", (await anon.req("GET", `/series/${slug}`)).code === 200);
  const list = await admin.req("GET", `/admin/tests?q=${TAG}`);
  check("tests page lists the new tests with their series", list.code === 200 && list.text.includes(`${TAG} Test 1`) && list.text.includes(`${TAG} Series`));

  await cleanup();
  await redis.quit();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
}

main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); }).finally(() => prisma.$disconnect());
