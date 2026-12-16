// Phase 5 pipeline smoke test. Needs: dev server :3000, Postgres, Redis, extractor :8000, worker running.
//   node scripts/smoke-docs.mjs
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = "http://localhost:3000";
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  -> ${extra}` : ""}`); };
const denied = (r) => r.code === 401 || r.code === 403; // role guard answers 401 for insufficient role
const section = (t) => console.log(`\n== ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  jar = new Map();
  #absorb(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req(method, path, body, raw) {
    const headers = { cookie: this.cookie };
    if (body !== undefined && !raw) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers, body: raw ? body : body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    return { code: res.status, json, text };
  }
  async login(email, password) {
    const csrf = await this.req("GET", "/api/auth/csrf");
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.json.csrfToken, email, password }) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
  upload(name, content, type = "application/octet-stream") {
    const fd = new FormData();
    fd.append("file", new Blob([content], { type }), name);
    return this.req("POST", "/api/admin/documents", fd, true);
  }
}

const PW = "Passw0rdX";
const TAG = "SmokeDocs";
const hash = await bcrypt.hash(PW, 4);
async function cleanup() {
  const docs = await prisma.document.findMany({ where: { uploadedBy: { email: { startsWith: "smoke-docs-" } } }, select: { id: true } });
  await prisma.question.deleteMany({ where: { OR: [{ subject: TAG }, { sourceDocumentId: { in: docs.map((d) => d.id) } }] } });
  await prisma.document.deleteMany({ where: { id: { in: docs.map((d) => d.id) } } });
  await prisma.auditLog.deleteMany({ where: { actor: { email: { startsWith: "smoke-docs-" } } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: "smoke-docs-" } } });
}

async function waitFor(admin, id, states, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await admin.req("GET", `/api/admin/documents/${id}`);
    if (states.includes(r.json?.job?.status)) return r.json;
    await sleep(500);
  }
  return (await admin.req("GET", `/api/admin/documents/${id}`)).json;
}

const CSV = [
  "Question,Option A,Option B,Option C,Option D,Correct,Explanation,Subject,Topic,Difficulty,Marks,Negative Marks",
  `What is 7 x 8?,54,56,58,64,B,7x8=56,${TAG},Multiplication,easy,2,0.5`,
  `Which are even numbers?,2,3,4,5,"A,C",,${TAG},Parity,medium,4,1`,
  `Question with no answer key,red,blue,,,,,${TAG},Misc,hard,1,0`,
].join("\n");

// Minimal text PDF (binary-safe path check: the worker must carry real PDF bytes intact to the extractor).
function makePdf(lines) {
  const esc = (s) => s.replace(/[()\\]/g, "\\$&");
  const stream = `BT /F1 12 Tf 14 TL 50 780 Td ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of await redis.keys("rl:login:smoke-docs-*")) await redis.del(k);
  for (const k of await redis.keys("rl:api:*doc-upload*")) await redis.del(k);
  await cleanup();
  await prisma.user.create({ data: { email: "smoke-docs-admin@example.com", name: "Docs Admin", role: "ADMIN", passwordHash: hash } });
  await prisma.user.create({ data: { email: "smoke-docs-student@example.com", name: "Docs Student", role: "STUDENT", passwordHash: hash } });
  const admin = new Client(), student = new Client(), anon = new Client();
  check("admin signs in", (await admin.login("smoke-docs-admin@example.com", PW))?.role === "ADMIN");
  await student.login("smoke-docs-student@example.com", PW);

  section("Access control");
  check("anonymous upload -> 401", (await anon.upload("q.csv", CSV)).code === 401);
  check("student upload denied", denied(await student.upload("q.csv", CSV)));
  check("student list denied", denied(await student.req("GET", "/api/admin/documents")));

  section("Upload validation");
  check("EXE renamed .csv with NUL bytes -> 415", (await admin.upload("evil.csv", new Uint8Array([0x4d, 0x5a, 0, 0, 1, 2]))).code === 415);
  check("PDF bytes with .csv extension -> 415", (await admin.upload("x.csv", "%PDF-1.4 hi")).code === 415);
  check("binary .txt -> 415", (await admin.upload("x.txt", Buffer.from([1, 0, 2, 0]))).code === 415);
  check(".exe -> 415", (await admin.upload("x.exe", "MZ")).code === 415);
  check("empty file -> 400", (await admin.upload("x.csv", "")).code === 400);
  check("no file field -> 400", (await admin.req("POST", "/api/admin/documents", new FormData(), true)).code === 400);
  check("JSON body instead of multipart -> 400", (await admin.req("POST", "/api/admin/documents", { a: 1 })).code === 400);

  section("CSV -> queue -> worker -> extractor");
  const up = await admin.upload("../../etc/passwd/paper one.csv", CSV, "text/csv");
  check("upload accepted (201) with job id", up.code === 201 && !!up.json?.jobId, up.text);
  const id = up.json.id;
  const doc = await waitFor(admin, id, ["EXTRACTED", "FAILED"]);
  check("job reaches EXTRACTED via worker", doc.job?.status === "EXTRACTED", JSON.stringify(doc.job));
  check("file name sanitised (no path segments)", doc.fileName === "paper one.csv", doc.fileName);
  check("3 questions extracted, progress 100", doc.job?.questionsFound === 3 && doc.job?.progress === 100);
  const [q1, q2, q3] = doc.result?.questions ?? [];
  check("Q1 parsed with correct option B, easy, 2/0.5", q1?.options[1].isCorrect && q1.difficulty === "EASY" && q1.marks === 2 && q1.negativeMarks === 0.5);
  check("Q2 is multi-answer A+C", q2?.type === "MULTI_MCQ" && q2.options[0].isCorrect && q2.options[2].isCorrect);
  check("Q3 flagged: no answer, low confidence, never guessed", q3?.issues.includes("Correct answer not found") && q3.confidence < 0.8 && !q3.options.some((o) => o.isCorrect));
  check("summary says 1 flagged", doc.job?.summary?.flagged === 1, JSON.stringify(doc.job?.summary));
  check("processing log recorded", doc.job?.logs?.some((l) => /Extracted 3/.test(l.msg)));
  const list = await admin.req("GET", "/api/admin/documents");
  check("list shows the document + summary", list.json?.items?.some((d) => d.id === id && d.job?.summary?.total === 3));
  check("list never exposes storage key or raw result", !/storageKey|resultJson/.test(list.text));

  section("Admin pages render");
  const pg = await admin.req("GET", "/admin/documents");
  check("documents page 200 lists the upload", pg.code === 200 && /paper one\.csv/.test(pg.text), String(pg.code));
  const rv = await admin.req("GET", `/admin/documents/${id}`);
  check("review page 200 with editable questions + import button", rv.code === 200 && /What is 7 x 8\?/.test(rv.text) && /Import \d+/.test(rv.text), String(rv.code));
  check("review page flags the unanswered question", /Correct answer not found/.test(rv.text));
  check("review page never leaks storage key", !/storageKey|documents\/20\d\d\//.test(rv.text));
  check("student cannot open documents page", (await student.req("GET", "/admin/documents")).code !== 200);
  check("unknown document page -> 404", (await admin.req("GET", "/admin/documents/nope")).code === 404);
  section("Review & import");
  check("no questions created before approval", (await prisma.question.count({ where: { sourceDocumentId: id } })) === 0);
  const items = [q1, q2].map((q) => ({ key: q.key, type: q.type, statement: q.statement, options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })), explanation: q.explanation, subject: TAG, topic: q.topic, difficulty: q.difficulty, marks: q.marks ?? 1, negativeMarks: q.negativeMarks ?? 0 }));
  const bad = await admin.req("POST", `/api/admin/documents/${id}/import`, { items: [{ ...items[0], options: items[0].options.map((o) => ({ ...o, isCorrect: false })) }] });
  check("invalid question (no correct option) -> 400 with key", bad.code === 400 && !!bad.json?.details?.[items[0].key], bad.text);
  check("nothing imported by the failed attempt (atomic)", (await prisma.question.count({ where: { sourceDocumentId: id } })) === 0);
  check("importing an unknown key -> 400", (await admin.req("POST", `/api/admin/documents/${id}/import`, { items: [{ ...items[0], key: 99 }] })).code === 400);
  check("student cannot import", denied(await student.req("POST", `/api/admin/documents/${id}/import`, { items })));

  const racers = await Promise.all([1, 2, 3].map(() => admin.req("POST", `/api/admin/documents/${id}/import`, { items, rejectKeys: [q3.key], status: "PENDING_REVIEW" })));
  const okCount = racers.filter((r) => r.code === 201).length;
  check("3 concurrent imports -> exactly one succeeds, others 400", okCount === 1 && racers.filter((r) => r.code === 400).length === 2, racers.map((r) => r.code).join(","));
  const made = await prisma.question.findMany({ where: { sourceDocumentId: id }, include: { options: true } });
  check("exactly 2 questions created (no duplicates from the race)", made.length === 2);
  check("imported as PENDING_REVIEW with provenance + confidence", made.every((q) => q.status === "PENDING_REVIEW" && q.sourceQuestionNo && q.confidence != null));
  check("options + correctness preserved", made.find((q) => q.statement.startsWith("What is 7"))?.options.filter((o) => o.isCorrect).map((o) => o.text).join() === "56");
  const after = await waitFor(admin, id, ["COMPLETED"], 3000);
  check("job COMPLETED once everything is resolved", after.job?.status === "COMPLETED" && after.job.summary.pending === 0, JSON.stringify(after.job?.summary));

  section("PDF through the same pipeline");
  const pdf = await admin.upload("paper.pdf", makePdf(["1. What is 9 x 9?", "(A) 72 (B) 81 (C) 91 (D) 99", "Ans: B", "2. Largest planet?", "A) Mars", "B) Jupiter", "C) Venus", "D) Earth", "Answer: B"]), "application/pdf");
  check("PDF upload accepted", pdf.code === 201, pdf.text);
  const pd = await waitFor(admin, pdf.json.id, ["EXTRACTED", "FAILED"]);
  check("PDF extracted (bytes intact end-to-end)", pd.job?.status === "EXTRACTED" && pd.job.questionsFound === 2, JSON.stringify(pd.job));
  check("PDF strategy pdf-text, 1 page, answers detected", pd.result?.strategy === "pdf-text" && pd.job?.totalPages === 1 && pd.result.questions[0].options[1].isCorrect && pd.result.questions[1].options[1].text === "Jupiter");
  section("Duplicates & re-upload");
  const up2 = await admin.upload("again.csv", CSV, "text/csv");
  check("same bytes flagged as duplicateOf the first upload", up2.code === 201 && up2.json?.duplicateOf?.id === id);
  const d2 = await waitFor(admin, up2.json.id, ["EXTRACTED", "FAILED"]);
  const items2 = d2.result.questions.slice(0, 2).map((q) => ({ key: q.key, type: q.type, statement: q.statement, options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })), subject: TAG, difficulty: q.difficulty, marks: 1, negativeMarks: 0 }));
  const dup = await admin.req("POST", `/api/admin/documents/${up2.json.id}/import`, { items: items2 });
  check("identical questions skipped as duplicates, not re-created", dup.code === 201 && dup.json.imported === 0 && dup.json.skippedDuplicates.length === 2, dup.text);
  check("bank still holds just 2 copies", (await prisma.question.count({ where: { subject: TAG } })) === 2);

  section("Failure handling");
  const badCsv = await admin.upload("bad.csv", "foo,bar\n1,2\n", "text/csv");
  const bd = await waitFor(admin, badCsv.json.id, ["FAILED", "EXTRACTED"]);
  check("file without required columns -> FAILED with a clear reason", bd.job?.status === "FAILED" && /required columns/i.test(bd.job.error ?? ""), JSON.stringify(bd.job));
  check("permanent failure is not retried by the queue (1 attempt)", bd.job?.attempts === 1, String(bd.job?.attempts));
  const retry = await admin.req("POST", `/api/admin/documents/${badCsv.json.id}/retry`);
  check("retry of a failed job accepted", retry.code === 201, retry.text);
  const bd2 = await waitFor(admin, badCsv.json.id, ["FAILED"], 15000);
  check("retried job fails again cleanly (attempts 2)", bd2.job?.status === "FAILED" && bd2.job.attempts === 2, JSON.stringify(bd2.job));
  check("retry of a non-failed job -> 409", (await admin.req("POST", `/api/admin/documents/${id}/retry`)).code === 409);
  const emptyQ = await admin.upload("empty.csv", "question,a,b,correct\n", "text/csv");
  const eq = await waitFor(admin, emptyQ.json.id, ["FAILED", "EXTRACTED"]);
  check("zero questions -> FAILED (not a silent empty success)", eq.job?.status === "FAILED", JSON.stringify(eq.job));

  section("Delete");
  check("student cannot delete", denied(await student.req("DELETE", `/api/admin/documents/${id}`)));
  check("admin deletes document", (await admin.req("DELETE", `/api/admin/documents/${id}`)).code === 200);
  check("imported questions survive deletion of their source", (await prisma.question.count({ where: { subject: TAG } })) === 2);
  check("unknown document -> 404", (await admin.req("GET", `/api/admin/documents/nope`)).code === 404);

  await cleanup();
  await redis.quit();
  await prisma.$disconnect();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
