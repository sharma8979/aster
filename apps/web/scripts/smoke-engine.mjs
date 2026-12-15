// Phase 4 engine smoke test (needs dev server on :3000, Postgres, Redis, .env).
//   node scripts/smoke-engine.mjs
// Creates "SmokeEng*" data + smoke-eng-* users directly via Prisma, drives the real HTTP API with
// genuinely concurrent requests, then deletes everything it created.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = "http://localhost:3000";
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  → ${extra}` : ""}`); };
const section = (t) => console.log(`\n== ${t}`);

class Client {
  jar = new Map();
  #absorb(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  async req(method, path, body) {
    const headers = { cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { code: res.status, json, text, location: res.headers.get("location") };
  }
  async login(email, password) {
    const csrf = await this.req("GET", "/api/auth/csrf");
    const res = await fetch(BASE + "/api/auth/callback/credentials", {
      method: "POST", redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: new URLSearchParams({ csrfToken: csrf.json.csrfToken, email, password }),
    });
    this.#absorb(res);
    const s = await this.req("GET", "/api/auth/session");
    return s.json?.user ?? null;
  }
}

const PW = "Passw0rdX";
const ids = {};

async function setup() {
  const stamp = Date.now();
  const hash = await bcrypt.hash(PW, 4);
  for (const [k, role] of [["a", "STUDENT"], ["b", "STUDENT"], ["admin", "ADMIN"]]) {
    ids[k] = (await prisma.user.create({ data: { email: `smoke-eng-${k}@example.com`, name: `Smoke ${k}`, role, passwordHash: hash } })).id;
  }
  const cat = await prisma.examCategory.create({ data: { slug: `smokeeng-${stamp}`, name: "SmokeEng Cat", status: "PUBLISHED" } });
  const exam = await prisma.examination.create({ data: { slug: `smokeeng-exam-${stamp}`, name: "SmokeEng Exam", categoryId: cat.id, status: "PUBLISHED" } });
  const free = await prisma.testSeries.create({ data: { examinationId: exam.id, slug: `smokeeng-free-${stamp}`, title: "SmokeEng Free", isFree: true, status: "PUBLISHED", publishedAt: new Date() } });
  const paid = await prisma.testSeries.create({ data: { examinationId: exam.id, slug: `smokeeng-paid-${stamp}`, title: "SmokeEng Paid", isFree: false, pricePaise: 49900, status: "PUBLISHED", publishedAt: new Date() } });

  const mkQ = async (n, type, correct) => prisma.question.create({
    data: {
      type, statement: `SmokeEng question ${n}?`, subject: "SmokeEng", topic: `T${n}`, status: "APPROVED", contentHash: `smokeeng-${stamp}-${n}`, explanation: n === 1 ? "EXPL-SECRET-1 because $6\\times 7=42$" : `EXPL-SECRET-${n}`,
      options: { create: ["A", "B", "C", "D"].map((l, i) => ({ label: l, text: `Q${n}-${l}`, isCorrect: correct.includes(i), sortOrder: i })) },
    },
    include: { options: true },
  });
  const qs = [await mkQ(1, "SINGLE_MCQ", [1]), await mkQ(2, "SINGLE_MCQ", [2]), await mkQ(3, "SINGLE_MCQ", [0]), await mkQ(4, "MULTI_MCQ", [0, 3])];

  const mkTest = async (seriesId, title, extra = {}) => {
    const t = await prisma.test.create({ data: { seriesId, title, durationMinutes: 30, totalMarks: 8, defaultMarks: 2, defaultNegative: 0.5, shuffleQuestions: true, shuffleOptions: true, status: "PUBLISHED", publishedAt: new Date(), ...extra, sections: { create: [{ name: "Sec 1", sortOrder: 0 }] } }, include: { sections: true } });
    for (const [i, q] of qs.entries()) await prisma.testQuestion.create({ data: { testId: t.id, sectionId: t.sections[0].id, questionId: q.id, sortOrder: i + 1, marks: 2, negativeMarks: 0.5 } });
    return t;
  };
  ids.freeTest = (await mkTest(free.id, "SmokeEng Free Test")).id;
  ids.paidTest = (await mkTest(paid.id, "SmokeEng Paid Test")).id;
  ids.previewTest = (await mkTest(paid.id, "SmokeEng Preview Test", { isFreePreview: true })).id;
  ids.emptyTest = (await prisma.test.create({ data: { seriesId: free.id, title: "SmokeEng Empty", durationMinutes: 10, totalMarks: 0, status: "PUBLISHED" } })).id;
  ids.draftTest = (await mkTest(free.id, "SmokeEng Draft Test", { status: "DRAFT" })).id;
  ids.paidSeries = paid.id;
  ids.qs = qs;
}

async function cleanup() {
  await prisma.testAttempt.deleteMany({ where: { OR: [{ user: { email: { startsWith: "smoke-eng-" } } }, { test: { title: { startsWith: "SmokeEng" } } }] } });
  await prisma.entitlement.deleteMany({ where: { user: { email: { startsWith: "smoke-eng-" } } } });
  await prisma.testQuestion.deleteMany({ where: { test: { title: { startsWith: "SmokeEng" } } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: "SmokeEng" } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: "SmokeEng" } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: "SmokeEng" } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: "SmokeEng" } } });
  await prisma.question.deleteMany({ where: { subject: "SmokeEng" } });
  await prisma.auditLog.deleteMany({ where: { actor: { email: { startsWith: "smoke-eng-" } } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: "smoke-eng-" } } });
}

async function main() {
  const redis = new Redis(process.env.REDIS_URL);
  for (const k of await redis.keys("rl:login:smoke-eng-*")) await redis.del(k);
  await cleanup();
  await setup();

  const a = new Client(), b = new Client(), admin = new Client(), anon = new Client();
  check("student A signs in", (await a.login("smoke-eng-a@example.com", PW))?.role === "STUDENT");
  await b.login("smoke-eng-b@example.com", PW);
  check("admin signs in", (await admin.login("smoke-eng-admin@example.com", PW))?.role === "ADMIN");

  section("Access control on start");
  check("anonymous start -> 401", (await anon.req("POST", `/api/tests/${ids.freeTest}/attempts`)).code === 401);
  check("paid test locked without entitlement -> 403", (await a.req("POST", `/api/tests/${ids.paidTest}/attempts`)).code === 403);
  check("unknown test -> 404", (await a.req("POST", `/api/tests/nope/attempts`)).code === 404);
  check("draft test is not startable -> 404", (await a.req("POST", `/api/tests/${ids.draftTest}/attempts`)).code === 404);
  check("test with no questions -> 409", (await a.req("POST", `/api/tests/${ids.emptyTest}/attempts`)).code === 409);
  const prev = await a.req("POST", `/api/tests/${ids.previewTest}/attempts`);
  check("free-preview test inside a paid series is startable", prev.code === 201);
  const adminStart = await admin.req("POST", `/api/tests/${ids.paidTest}/attempts`);
  check("staff may start paid tests (QA)", adminStart.code === 201);

  section("Concurrent starts create exactly one attempt");
  const racers = await Promise.all(Array.from({ length: 8 }, () => b.req("POST", `/api/tests/${ids.freeTest}/attempts`)));
  const attemptIds = new Set(racers.map((r) => r.json?.attemptId));
  check("8 parallel starts -> all succeed", racers.every((r) => r.code === 201));
  check("…and all return the SAME attempt", attemptIds.size === 1, [...attemptIds].join(","));
  check("exactly one IN_PROGRESS row in DB", (await prisma.testAttempt.count({ where: { userId: ids.b, testId: ids.freeTest, status: "IN_PROGRESS" } })) === 1);
  check("resumed flag set on later calls", racers.filter((r) => r.json.resumed).length === 7);

  section("Pages render for a signed-in student");
  const intro = await a.req("GET", `/tests/${ids.freeTest}/instructions`);
  check("instructions page 200 with Start/Resume", intro.code === 200 && /Resume|Start/i.test(intro.text), String(intro.code));
  check("instructions page anonymous -> redirect to login", (await anon.req("GET", `/tests/${ids.freeTest}/instructions`)).code >= 300);
  section("Exam payload: no answers leak, timer is server-side");
  const start = await a.req("POST", `/api/tests/${ids.freeTest}/attempts`);
  const attemptId = start.json.attemptId;
  const view = await a.req("GET", `/api/attempts/${attemptId}`);
  const raw = view.text;
  check("GET attempt 200 with 4 questions", view.code === 200 && view.json.questions.length === 4);
  check("payload has no isCorrect / explanation / answer keys", !/isCorrect|explanation|correctOption|EXPL-SECRET/i.test(raw));
  check("remaining time ≈ 30 min (server computed)", Math.abs(view.json.remainingMs - 30 * 60_000) < 15_000, String(view.json.remainingMs));
  check("every question has its 4 options", view.json.questions.every((q) => q.options.length === 4));
  check("other student cannot read the attempt -> 404", (await b.req("GET", `/api/attempts/${attemptId}`)).code === 404);
  check("admin cannot read a student's attempt -> 404", (await admin.req("GET", `/api/attempts/${attemptId}`)).code === 404);
  check("anonymous cannot read -> 401", (await anon.req("GET", `/api/attempts/${attemptId}`)).code === 401);

  // Map shuffled payload back to ground truth via option text ("Q1-B").
  const byNum = new Map(ids.qs.map((q, i) => [`SmokeEng question ${i + 1}?`, q]));
  const Q = view.json.questions.map((q) => {
    const truth = byNum.get(q.statement);
    const optId = (label) => q.options.find((o) => o.text.endsWith(`-${label}`)).id;
    return { tq: q.id, truth, optId, q };
  });
  const q1 = Q.find((x) => x.q.statement.includes("question 1?")), q2 = Q.find((x) => x.q.statement.includes("question 2?"));
  const q3 = Q.find((x) => x.q.statement.includes("question 3?")), q4 = Q.find((x) => x.q.statement.includes("question 4?"));
  check("shuffled order stored (4 distinct tq ids)", new Set(Q.map((x) => x.tq)).size === 4);

  section("Autosave");
  const put = (client, id, updates) => client.req("PUT", `/api/attempts/${id}/responses`, { updates });
  let r = await put(a, attemptId, [{ testQuestionId: q1.tq, selectedOptionIds: [q1.optId("B")], visited: true, timeSpentSeconds: 12 }]); // correct
  check("save correct answer for Q1", r.code === 200 && typeof r.json.remainingMs === "number");
  r = await put(a, attemptId, [{ testQuestionId: q2.tq, selectedOptionIds: [q2.optId("A")], timeSpentSeconds: 5 }]); // wrong (correct is C)
  check("save wrong answer for Q2", r.code === 200);
  await put(a, attemptId, [{ testQuestionId: q3.tq, visited: true }]); // visited, unanswered
  r = await put(a, attemptId, [{ testQuestionId: q4.tq, selectedOptionIds: [q4.optId("A"), q4.optId("D")], marked: true }]); // multi correct + marked
  check("save multi-answer + mark for review", r.code === 200);
  check("two options on a single-answer question -> 400", (await put(a, attemptId, [{ testQuestionId: q1.tq, selectedOptionIds: [q1.optId("A"), q1.optId("B")] }])).code === 400);
  check("option from another question -> 400", (await put(a, attemptId, [{ testQuestionId: q1.tq, selectedOptionIds: [q2.optId("A")] }])).code === 400);
  check("unknown question -> 400", (await put(a, attemptId, [{ testQuestionId: "nope", selectedOptionIds: [] }])).code === 400);
  check("duplicate option ids -> 400", (await put(a, attemptId, [{ testQuestionId: q4.tq, selectedOptionIds: [q4.optId("A"), q4.optId("A")] }])).code === 400);
  check("student B cannot save into A's attempt -> 404", (await put(b, attemptId, [{ testQuestionId: q1.tq, selectedOptionIds: [] }])).code === 404);
  check("retry of the same batch is idempotent", (await put(a, attemptId, [{ testQuestionId: q1.tq, selectedOptionIds: [q1.optId("B")], timeSpentSeconds: 12 }])).code === 200);
  await put(a, attemptId, [{ testQuestionId: q1.tq, timeSpentSeconds: 3 }]); // stale/lower time must not reduce
  const rowQ1 = await prisma.attemptResponse.findFirst({ where: { attemptId, testQuestionId: q1.tq } });
  check("time spent never goes backwards", rowQ1.timeSpentSeconds === 12, String(rowQ1.timeSpentSeconds));
  check("batch of several updates in one request", (await put(a, attemptId, [{ testQuestionId: q3.tq, visited: true }, { testQuestionId: q2.tq, visited: true }])).code === 200);

  section("Refresh recovery");
  const again = await a.req("GET", `/api/attempts/${attemptId}`);
  const rs = again.json.responses;
  check("answers survive a reload", rs[q1.tq].selected[0] === q1.optId("B") && rs[q2.tq].selected[0] === q2.optId("A"));
  check("palette statuses restored", rs[q1.tq].status === "ANSWERED" && rs[q3.tq].status === "NOT_ANSWERED" && rs[q4.tq].status === "ANSWERED_MARKED");
  check("same question order after reload", JSON.stringify(again.json.questions.map((x) => x.id)) === JSON.stringify(view.json.questions.map((x) => x.id)));
  check("timer keeps counting (not reset)", again.json.remainingMs <= view.json.remainingMs);

  const livePage = await a.req("GET", `/attempt/${attemptId}`);
  check("attempt page renders (200) and ships no isCorrect/explanation", livePage.code === 200 && !/isCorrect|explanation/.test(livePage.text), String(livePage.code));
  check("result page before submit redirects/blocks", (await a.req("GET", `/attempt/${attemptId}/result`)).code !== 200);
  section("Submit + evaluation (server-side, concurrency-safe)");
  const subs = await Promise.all(Array.from({ length: 6 }, () => a.req("POST", `/api/attempts/${attemptId}/submit`)));
  check("6 parallel submits all succeed", subs.every((s) => s.code === 200));
  check("exactly ONE result row created", (await prisma.testResult.count({ where: { attemptId } })) === 1);
  const res = await prisma.testResult.findUnique({ where: { attemptId } });
  check("score = +2 (Q1) −0.5 (Q2) +0 (Q3) +2 (Q4) = 3.5", Number(res.score) === 3.5, String(res.score));
  check("max 8, attempted 3, correct 2, incorrect 1, unattempted 1", Number(res.maxScore) === 8 && res.attempted === 3 && res.correct === 2 && res.incorrect === 1 && res.unattempted === 1);
  check("accuracy 66.67 / percentage 43.75", Math.abs(res.accuracy - 66.67) < 0.01 && Math.abs(res.percentage - 43.75) < 0.01, `${res.accuracy}/${res.percentage}`);
  check("section + subject + topic breakdown stored", res.breakdown.sections.length === 1 && res.breakdown.topics.length === 4 && res.breakdown.subjects[0].name === "SmokeEng");
  check("attempt marked SUBMITTED with submittedAt", (await prisma.testAttempt.findUnique({ where: { id: attemptId } })).status === "SUBMITTED");
  const persisted = await prisma.attemptResponse.findFirst({ where: { attemptId, testQuestionId: q2.tq } });
  check("per-question correctness persisted", persisted.isCorrect === false && Number(persisted.marksAwarded) === -0.5);
  const resPage = await a.req("GET", `/attempt/${attemptId}/result`);
  check("result page renders after submit", resPage.code === 200 && /3\.5/.test(resPage.text), String(resPage.code));
  check("LaTeX in a question renders as KaTeX on the result page", /class="katex"/.test(resPage.text) && !/\$6\\times 7=42\$/.test(resPage.text));
  check("finished attempt page redirects to result", (await a.req("GET", `/attempt/${attemptId}`)).code >= 300);
  check("other student cannot view result page", (await b.req("GET", `/attempt/${attemptId}/result`)).code === 404);
  check("repeat submit is idempotent", (await a.req("POST", `/api/attempts/${attemptId}/submit`)).json.status === "SUBMITTED");
  check("save after submit -> 409 submitted", (await put(a, attemptId, [{ testQuestionId: q1.tq, selectedOptionIds: [] }])).json?.code === "submitted");
  check("GET after submit reports finished", (await a.req("GET", `/api/attempts/${attemptId}`)).json.finished === true);
  check("B cannot submit A's attempt -> 404", (await b.req("POST", `/api/attempts/${attemptId}/submit`)).code === 404);

  section("Re-attempts are independent");
  const second = await a.req("POST", `/api/tests/${ids.freeTest}/attempts`);
  check("a new attempt after submitting gets a new id", second.json.attemptId !== attemptId && second.json.resumed === false);
  const v2 = await a.req("GET", `/api/attempts/${second.json.attemptId}`);
  check("fresh attempt starts with no answers", Object.keys(v2.json.responses).length === 0);

  section("Expiry is enforced by the server");
  const q2a = { tq: v2.json.questions[0].id, opt: v2.json.questions[0].options[0].id };
  await put(a, second.json.attemptId, [{ testQuestionId: q2a.tq, selectedOptionIds: [q2a.opt] }]);
  await prisma.testAttempt.update({ where: { id: second.json.attemptId }, data: { expiresAt: new Date(Date.now() - 2_000) } });
  r = await put(a, second.json.attemptId, [{ testQuestionId: q2a.tq, selectedOptionIds: [] }]);
  check("save 2s after the deadline is still accepted (grace)", r.code === 200, JSON.stringify(r.json));
  await prisma.testAttempt.update({ where: { id: second.json.attemptId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  r = await put(a, second.json.attemptId, [{ testQuestionId: q2a.tq, selectedOptionIds: [q2a.opt] }]);
  check("save 60s after the deadline -> 409 expired", r.code === 409 && r.json.code === "expired", JSON.stringify(r.json));
  const exp = await prisma.testAttempt.findUnique({ where: { id: second.json.attemptId }, include: { result: true } });
  check("expired attempt auto-submitted with a result", exp.status === "AUTO_SUBMITTED" && !!exp.result);
  check("late save did NOT change the answers", (await prisma.attemptResponse.findFirst({ where: { attemptId: second.json.attemptId, testQuestionId: q2a.tq } })).selectedOptionIds.length === 0);
  check("submittedAt is capped at the deadline", exp.submittedAt <= exp.expiresAt);

  section("Opening an expired attempt finalizes it; sweeper handles abandoned ones");
  const third = await a.req("POST", `/api/tests/${ids.freeTest}/attempts`);
  await prisma.testAttempt.update({ where: { id: third.json.attemptId }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  check("GET on an expired attempt -> finished", (await a.req("GET", `/api/attempts/${third.json.attemptId}`)).json.finished === true);
  check("…and it was AUTO_SUBMITTED", (await prisma.testAttempt.findUnique({ where: { id: third.json.attemptId } })).status === "AUTO_SUBMITTED");

  const fourth = await b.req("POST", `/api/tests/${ids.previewTest}/attempts`);
  const fifth = await a.req("POST", `/api/tests/${ids.previewTest}/attempts`).then(() => null);
  void fifth;
  await prisma.testAttempt.updateMany({ where: { userId: { in: [ids.a, ids.b] }, status: "IN_PROGRESS" }, data: { expiresAt: new Date(Date.now() - 120_000) } });
  check("sweeper rejects a missing secret -> 401", (await anon.req("POST", "/api/internal/sweep-attempts")).code === 401);
  const swept = await fetch(BASE + "/api/internal/sweep-attempts", { method: "POST", headers: { "x-cron-secret": process.env.CRON_SECRET } }).then((x) => x.json());
  check("sweeper auto-submits abandoned attempts", swept.finalized >= 2, JSON.stringify(swept));
  check("no expired IN_PROGRESS attempts remain", (await prisma.testAttempt.count({ where: { user: { email: { startsWith: "smoke-eng-" } }, status: "IN_PROGRESS", expiresAt: { lt: new Date() } } })) === 0);
  void fourth;

  section("Entitlements unlock paid tests");
  await prisma.entitlement.create({ data: { userId: ids.a, seriesId: ids.paidSeries, status: "ACTIVE" } });
  const unlocked = await a.req("POST", `/api/tests/${ids.paidTest}/attempts`);
  check("after entitlement, paid test starts", unlocked.code === 201, `${unlocked.code} ${unlocked.text}`);
  await prisma.entitlement.updateMany({ where: { userId: ids.a }, data: { status: "REVOKED" } });
  await prisma.testAttempt.updateMany({ where: { userId: ids.a, testId: ids.paidTest }, data: { status: "SUBMITTED" } });
  const relocked = await a.req("POST", `/api/tests/${ids.paidTest}/attempts`);
  check("revoked entitlement locks it again", relocked.code === 403, `${relocked.code} ${relocked.text}`);

  await redis.quit();
}

try { await main(); } catch (e) { fail++; console.error("\nUNEXPECTED:", e); }
finally { await cleanup().catch((e) => console.error("cleanup failed", e)); await prisma.$disconnect(); }
console.log(`\nPassed: ${pass}  Failed: ${fail}`);
process.exit(fail ? 1 : 0);
