// Questions come from uploaded files, straight into a test (no typing them into the bank).
//   node scripts/smoke-import.mjs   (dev server + worker + extractor running)
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";
import { setTimeout as sleep } from "node:timers/promises";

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
  async req(method, path, body, raw) {
    const headers = { cookie: this.cookie, origin: BASE };
    if (body !== undefined && !raw) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), redirect: "manual" });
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
  upload(name, content) { const fd = new FormData(); fd.append("file", new Blob([content]), name); return this.req("POST", "/api/admin/documents", fd, true); }
}
async function waitDoc(admin, id) {
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    const r = await admin.req("GET", `/api/admin/documents/${id}`);
    if (["EXTRACTED", "COMPLETED", "FAILED"].includes(r.json?.job?.status)) return r.json;
    await sleep(600);
  }
  return (await admin.req("GET", `/api/admin/documents/${id}`)).json;
}

const PW = "Passw0rdX", TAG = "SmokeImport", STAMP = Date.now();
async function cleanup() {
  const docs = await prisma.document.findMany({ where: { uploadedBy: { email: { startsWith: "smoke-im-" } } }, select: { id: true } });
  const tests = await prisma.test.findMany({ where: { title: { startsWith: TAG } }, select: { id: true } });
  await prisma.testQuestion.deleteMany({ where: { testId: { in: tests.map((t) => t.id) } } });
  await prisma.testSection.deleteMany({ where: { testId: { in: tests.map((t) => t.id) } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.question.deleteMany({ where: { sourceDocumentId: { in: docs.map((d) => d.id) } } });
  await prisma.document.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.auditLog.deleteMany({ where: { actor: { email: { startsWith: "smoke-im-" } } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: "smoke-im-" } } });
}
const item = (c, key) => ({ key, type: c.type, statement: c.statement, options: c.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })), difficulty: "MEDIUM", marks: 1, negativeMarks: 0 });

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of await redis.keys("*smoke-im-*")) await redis.del(k);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4);
  await prisma.user.create({ data: { email: "smoke-im-admin@example.com", name: "Im Admin", role: "ADMIN", passwordHash: hash } });
  await prisma.user.create({ data: { email: "smoke-im-student@example.com", name: "Im Student", role: "STUDENT", passwordHash: hash } });
  const admin = new Client(), student = new Client();
  await admin.login("smoke-im-admin@example.com", PW); await student.login("smoke-im-student@example.com", PW);

  const cat = await admin.req("POST", "/api/admin/categories", { name: `${TAG} Cat`, status: "PUBLISHED" });
  const exam = await admin.req("POST", "/api/admin/examinations", { categoryId: cat.json.id, name: `${TAG} Exam`, status: "PUBLISHED" });
  const series = await admin.req("POST", "/api/admin/series", { examinationId: exam.json.id, title: `${TAG} Series`, isFree: true, pricePaise: 0, difficulty: "MEDIUM" });
  const test = await admin.req("POST", "/api/admin/tests", { seriesId: series.json.id, title: `${TAG} Test`, durationMinutes: 20, defaultMarks: 2, defaultNegative: 0.5, shuffleQuestions: false, shuffleOptions: false, isFreePreview: false });
  const testId = test.json?.id;
  check("fixture test created", !!testId);

  section("The UI offers files, not typing");
  const bank = await admin.req("GET", "/admin/questions");
  check("question bank has no 'New question' button and points to uploads", !bank.text.includes("New question") && bank.text.includes("Upload a file") && bank.text.includes("not typed in here"));
  const builder = await admin.req("GET", `/admin/tests/${testId}`);
  check("test builder offers 'Import questions from a file'", builder.code === 200 && builder.text.includes("Import questions from a file"), String(builder.code));
  check("test builder no longer links to creating a new question", !builder.text.includes("New question"));

  section("Text file -> questions");
  const txt = `1. ${TAG} capital of France ${STAMP}?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\n\n2. ${TAG} two plus two ${STAMP}?\n(A) 3\n(B) 4\n(C) 5\n(D) 6\n\n3. ${TAG} largest planet ${STAMP}?\n(A) Mars\n(B) Venus\n(C) Jupiter\n(D) Earth\n\nAnswers: 1-B, 2-B, 3-C\n`;
  const up = await admin.upload("paper.txt", txt);
  check(".txt upload accepted", up.code === 201 && !!up.json?.id, `${up.code} ${up.text.slice(0, 120)}`);
  const doc = await waitDoc(admin, up.json.id);
  check("worker extracted three questions with answers", doc.job?.status === "EXTRACTED" && doc.result?.questions?.length === 3 && doc.result.questions.every((q) => q.options.filter((o) => o.isCorrect).length === 1), `${doc.job?.status} ${doc.result?.questions?.length}`);
  check("strategy is txt-text", doc.result?.strategy === "txt-text", doc.result?.strategy);

  section("Review result goes straight into the test");
  const qs = doc.result.questions;
  const imp = await admin.req("POST", `/api/admin/documents/${up.json.id}/import`, { status: "APPROVED", items: qs.slice(0, 2).map((q) => item(q, q.key)) });
  check("import returns the placed (approved) questions in order", imp.code < 300 && imp.json?.placed?.length === 2 && imp.json.placed[0].statement === qs[0].statement && imp.json.placed[0].options.length === 4, `${imp.code} ${imp.text.slice(0, 160)}`);
  check("placed questions carry their options and correct answers", imp.json.placed[0].options.some((o) => o.isCorrect));
  check("one question still waits for review", imp.json?.remaining === 1);
  const placed = imp.json.placed;
  const save = await admin.req("PUT", `/api/admin/tests/${testId}/structure`, { sections: [{ name: "Section 1", durationMinutes: null }], questions: placed.map((p) => ({ questionId: p.id, sectionIndex: 0, marks: 2, negativeMarks: 0.5 })) });
  check("placed questions save into the test", save.code < 300, `${save.code} ${save.text.slice(0, 120)}`);
  const rows = await prisma.testQuestion.findMany({ where: { testId }, orderBy: { sortOrder: "asc" } });
  check("test has the 2 questions in order, total 4 marks", rows.length === 2 && rows[0].questionId === placed[0].id && Number((await prisma.test.findUnique({ where: { id: testId } })).totalMarks) === 4);

  section("Importing the rest, and duplicates are reused");
  const imp2 = await admin.req("POST", `/api/admin/documents/${up.json.id}/import`, { status: "APPROVED", items: [item(qs[2], qs[2].key)] });
  check("last question imported; document completed", imp2.json?.placed?.length === 1 && imp2.json.completed === true);
  const again = await admin.upload("paper-copy.txt", txt + "\n");
  const doc2 = await waitDoc(admin, again.json.id);
  const imp3 = await admin.req("POST", `/api/admin/documents/${again.json.id}/import`, { status: "APPROVED", items: doc2.result.questions.map((q) => item(q, q.key)) });
  check("a second upload of the same questions creates no copies", imp3.json?.imported === 0 && imp3.json?.skippedDuplicates?.length === 3, JSON.stringify(imp3.json).slice(0, 200));
  check("...but still returns the existing approved questions so they can be added to a test", imp3.json?.placed?.length === 3 && imp3.json.placed.some((p) => p.id === placed[0].id));

  section("Other formats and bad files");
  const csv = await admin.upload("paper.csv", `question,option_a,option_b,option_c,option_d,correct\n${TAG} csv one ${STAMP},red,blue,green,pink,B\n${TAG} csv two ${STAMP},1,2,3,4,C\n`);
  const cdoc = await waitDoc(admin, csv.json.id);
  check("CSV still works", cdoc.result?.questions?.length === 2, JSON.stringify(cdoc.job));
  const md = await admin.upload("paper.md", `1. ${TAG} md question ${STAMP}?\nA) one\nB) two\nC) three\nD) four\nAnswer: B\n`);
  const mdoc = await waitDoc(admin, md.json.id);
  check("Markdown (.md) is read like text", mdoc.result?.questions?.length === 1 && mdoc.result.questions[0].options[1].isCorrect === true);
  check("binary pretending to be .txt is refused", (await admin.upload("evil.txt", Buffer.from([1, 2, 0, 3, 0, 0]))).code === 415);
  check("unsupported extension is refused", (await admin.upload("paper.exe", "MZ")).code === 415);
  check("student cannot upload or import", (await student.upload("p.txt", txt)).code >= 401 && (await student.req("POST", `/api/admin/documents/${up.json.id}/import`, { items: [] })).code >= 400);

  section("Publish");
  const pub = await admin.req("POST", `/api/admin/tests/${testId}/publish`);
  check("test built from the uploaded file publishes", pub.code < 300, `${pub.code} ${pub.text.slice(0, 120)}`);

  await cleanup(); for (const k of await redis.keys("*smoke-im-*")) await redis.del(k); await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); }).finally(() => prisma.$disconnect());
