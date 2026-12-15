// All-Access Pass smoke test: plans, checkout, access, renewal, lifetime, expiry and refund.
// Runs a local stand-in for the Razorpay REST API. Start the dev server with the same env as smoke-pay.mjs:
//   $env:RAZORPAY_KEY_ID="rzp_test_local"; $env:RAZORPAY_KEY_SECRET="local_key_secret"; $env:RAZORPAY_WEBHOOK_SECRET="local_wh_secret"
//   $env:RAZORPAY_API_BASE="http://localhost:4010"; npm run dev
//   node scripts/smoke-pass.mjs
import http from "node:http";
import { createHmac, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import Redis from "ioredis";

try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* CI provides env directly */ }
const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const KEY_ID = process.env.RAZORPAY_KEY_ID, KEY_SECRET = process.env.RAZORPAY_KEY_SECRET, WH_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
if (!KEY_ID || !KEY_SECRET || !WH_SECRET || process.env.RAZORPAY_API_BASE !== "http://localhost:4010") {
  console.error("Set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET and RAZORPAY_API_BASE=http://localhost:4010 (same values as the dev server)."); process.exit(2);
}
const prisma = new PrismaClient();
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => { if (cond) pass++; else fail++; console.log(`  ${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `  -> ${extra}` : ""}`); };
const section = (t) => console.log(`\n== ${t}`);
const denied = (r) => r.code === 401 || r.code === 403;
const hmac = (secret, data) => createHmac("sha256", secret).update(data).digest("hex");
const rid = (p) => `${p}_${randomBytes(7).toString("hex")}`;
const DAY = 86_400_000;

// ── stand-in Razorpay API ──────────────────────────────────────────────────
const rzp = { orders: [], refunds: [] };
const fake = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    const auth = Buffer.from((req.headers.authorization ?? "").replace("Basic ", ""), "base64").toString();
    if (auth !== `${KEY_ID}:${KEY_SECRET}`) return send(401, { error: { description: "Authentication failed" } });
    const json = body ? JSON.parse(body) : {};
    if (req.method === "POST" && req.url === "/v1/orders") {
      const o = { id: rid("order"), amount: json.amount, currency: json.currency, receipt: json.receipt, notes: json.notes, status: "created" };
      rzp.orders.push(o); return send(200, o);
    }
    const m = req.url.match(/^\/v1\/payments\/([^/]+)\/refund$/);
    if (req.method === "POST" && m) {
      const r = { id: rid("rfnd"), payment_id: m[1], amount: json.amount, status: "processed" };
      rzp.refunds.push(r); return send(200, r);
    }
    send(404, { error: { description: "not found" } });
  });
});

class Client {
  jar = new Map();
  #absorb(res) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); } }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req(method, path, body, headers = {}) {
    const h = { cookie: this.cookie, ...headers };
    if (body !== undefined && !h["content-type"]) h["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), redirect: "manual" });
    this.#absorb(res);
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
    return { code: res.status, json, text };
  }
  async login(email, password) {
    const csrf = await this.req("GET", "/api/auth/csrf");
    const res = await fetch(BASE + "/api/auth/callback/credentials", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", cookie: this.cookie }, body: new URLSearchParams({ csrfToken: csrf.json.csrfToken, email, password }) });
    this.#absorb(res);
    return (await this.req("GET", "/api/auth/session")).json?.user ?? null;
  }
}

const PW = "Passw0rdX", TAG = "SmokePass";
const ids = {};

async function cleanup() {
  const users = await prisma.user.findMany({ where: { email: { startsWith: "smoke-ps-" } }, select: { id: true } });
  const uid = users.map((u) => u.id);
  const pids = (await prisma.purchase.findMany({ where: { userId: { in: uid } }, select: { id: true } })).map((p) => p.id);
  await prisma.subscription.deleteMany({ where: { userId: { in: uid } } });
  await prisma.refund.deleteMany({ where: { payment: { purchaseId: { in: pids } } } });
  await prisma.entitlement.deleteMany({ where: { userId: { in: uid } } });
  await prisma.testAttempt.deleteMany({ where: { userId: { in: uid } } });
  await prisma.payment.deleteMany({ where: { purchaseId: { in: pids } } });
  await prisma.purchase.deleteMany({ where: { id: { in: pids } } });
  await prisma.accessPlan.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.webhookEvent.deleteMany({ where: { id: { startsWith: "evt_smokeps_" } } });
  await prisma.testQuestion.deleteMany({ where: { test: { title: { startsWith: TAG } } } });
  await prisma.testSection.deleteMany({ where: { test: { title: { startsWith: TAG } } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.question.deleteMany({ where: { subject: TAG } });
  await prisma.auditLog.deleteMany({ where: { actorId: { in: uid } } });
  await prisma.user.deleteMany({ where: { id: { in: uid } } });
}

async function makeSeries(suffix, price) {
  const stamp = Date.now() + Math.floor(Math.random() * 1e6);
  const s = await prisma.testSeries.create({ data: { examinationId: ids.exam, slug: `smokeps-${suffix}-${stamp}`, title: `${TAG} ${suffix}`, status: "PUBLISHED", publishedAt: new Date(), isFree: false, pricePaise: price } });
  const q = await prisma.question.create({ data: { type: "SINGLE_MCQ", statement: `${TAG} q ${suffix}?`, subject: TAG, status: "APPROVED", contentHash: `smokeps-${suffix}-${stamp}`, options: { create: ["A", "B"].map((l, i) => ({ label: l, text: `o${l}`, isCorrect: i === 0, sortOrder: i })) } } });
  const t = await prisma.test.create({ data: { seriesId: s.id, title: `${TAG} test ${suffix}`, durationMinutes: 10, totalMarks: 1, defaultMarks: 1, status: "PUBLISHED", publishedAt: new Date(), sections: { create: [{ name: "S", sortOrder: 0 }] } }, include: { sections: true } });
  await prisma.testQuestion.create({ data: { testId: t.id, sectionId: t.sections[0].id, questionId: q.id, sortOrder: 1, marks: 1, negativeMarks: 0 } });
  return { series: s, test: t };
}

const verifyBody = (orderId, paymentId) => ({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: hmac(KEY_SECRET, `${orderId}|${paymentId}`) });
const payEntity = (orderId, paymentId, amount) => ({ payment: { entity: { id: paymentId, order_id: orderId, amount, method: "upi", status: "captured" } } });
const webhook = (c, event, payload) => {
  const raw = JSON.stringify({ entity: "event", event, payload });
  return c.req("POST", "/api/webhooks/razorpay", raw, { "x-razorpay-signature": hmac(WH_SECRET, raw), "x-razorpay-event-id": `evt_smokeps_${rid("e")}` });
};
const gated = (r) => /Unlock this series/.test(r.text);

async function main() {
  await new Promise((r) => fake.listen(4010, r));
  const redis = new Redis(process.env.REDIS_URL);
  for (const pat of ["rl:login:smoke-ps-*", "rl:api:*pay-*"]) for (const k of await redis.keys(pat)) await redis.del(k);
  await cleanup();
  const hash = await bcrypt.hash(PW, 4);
  for (const [k, role] of [["a", "STUDENT"], ["b", "STUDENT"], ["admin", "ADMIN"], ["super", "SUPER_ADMIN"]]) ids[k] = (await prisma.user.create({ data: { email: `smoke-ps-${k}@example.com`, name: `Ps ${k}`, role, passwordHash: hash } })).id;
  const stamp = Date.now();
  const cat = await prisma.examCategory.create({ data: { slug: `smokeps-${stamp}`, name: `${TAG} Cat`, status: "PUBLISHED" } });
  ids.exam = (await prisma.examination.create({ data: { slug: `smokeps-e-${stamp}`, name: `${TAG} Exam`, categoryId: cat.id, status: "PUBLISHED" } })).id;
  const first = await makeSeries("first", 49900);
  const a = new Client(), b = new Client(), admin = new Client(), sup = new Client(), anon = new Client();
  check("users sign in", (await a.login("smoke-ps-a@example.com", PW))?.role === "STUDENT" && (await b.login("smoke-ps-b@example.com", PW)) && (await admin.login("smoke-ps-admin@example.com", PW))?.role === "ADMIN" && (await sup.login("smoke-ps-super@example.com", PW))?.role === "SUPER_ADMIN");

  section("Admin manages passes");
  check("student cannot create a pass", denied(await a.req("POST", "/api/admin/plans", { name: `${TAG} X`, pricePaise: 10000 })));
  check("anonymous cannot list passes", (await anon.req("GET", "/api/admin/plans")).code === 401);
  check("price below Rs 1 rejected", (await admin.req("POST", "/api/admin/plans", { name: `${TAG} Cheap`, pricePaise: 50 })).code === 400);
  const yearly = await admin.req("POST", "/api/admin/plans", { name: `${TAG} Yearly`, pricePaise: 99900, durationDays: 365, features: ["Priority support"], highlight: true, status: "PUBLISHED" });
  const life = await admin.req("POST", "/api/admin/plans", { name: `${TAG} Lifetime`, pricePaise: 499900, durationDays: null, status: "PUBLISHED" });
  const draft = await admin.req("POST", "/api/admin/plans", { name: `${TAG} Draft`, pricePaise: 10000, durationDays: 30 });
  check("passes created (201)", yearly.code === 201 && life.code === 201 && draft.code === 201 && draft.json.status === "DRAFT", [yearly.code, life.code, draft.code].join("/"));
  check("admin pass page renders", (await admin.req("GET", "/admin/plans")).text.includes(`${TAG} Yearly`));
  check("student cannot open the admin pass page", (await a.req("GET", "/admin/plans")).code !== 200);

  section("Pricing page");
  const pr = await anon.req("GET", "/pricing");
  check("anonymous sees published passes with price and Sign in to buy", pr.code === 200 && pr.text.includes(`${TAG} Yearly`) && pr.text.includes("₹999") && pr.text.includes("Priority support") && pr.text.includes("Sign in to buy"), String(pr.code));
  check("draft pass is hidden", !pr.text.includes(`${TAG} Draft`));
  check("series page advertises the pass", (await a.req("GET", `/series/${first.series.slug}`)).text.includes("All-Access Pass"));

  section("Before buying");
  check("paid test is locked without a pass", gated(await a.req("GET", `/tests/${first.test.id}/instructions`)));
  check("starting the test is refused", (await a.req("POST", `/api/tests/${first.test.id}/attempts`)).code >= 400);

  section("Pass checkout");
  check("anonymous checkout -> 401", (await anon.req("POST", `/api/plans/${yearly.json.id}/checkout`)).code === 401);
  check("draft pass -> 404", (await a.req("POST", `/api/plans/${draft.json.id}/checkout`)).code === 404);
  check("unknown pass -> 404", (await a.req("POST", "/api/plans/nope/checkout")).code === 404);
  const co = await a.req("POST", `/api/plans/${yearly.json.id}/checkout`, { amountPaise: 1 });
  check("order uses the database price, never the one the client sends", co.code === 201 && co.json.amount === 99900 && rzp.orders.at(-1)?.amount === 99900 && rzp.orders.at(-1).notes.planId === yearly.json.id, co.text);
  check("secrets are not sent to the browser", !co.text.includes(KEY_SECRET) && !co.text.includes(WH_SECRET));
  check("repeat checkout reuses the open order", (await a.req("POST", `/api/plans/${yearly.json.id}/checkout`)).json?.orderId === co.json.orderId);
  const row = await prisma.purchase.findFirst({ where: { userId: ids.a, planId: yearly.json.id } });
  check("purchase targets the plan, not a series", row && row.seriesId === null && row.planId === yearly.json.id);
  check("database rejects a purchase with both targets", await prisma.purchase.create({ data: { userId: ids.a, seriesId: first.series.id, planId: yearly.json.id, amountPaise: 1 } }).then(() => false, () => true));
  check("database rejects a purchase with no target", await prisma.purchase.create({ data: { userId: ids.a, amountPaise: 1 } }).then(() => false, () => true));
  check("no access before verifying payment", gated(await a.req("GET", `/tests/${first.test.id}/instructions`)));

  section("Payment verified -> pass active");
  const payId = rid("pay");
  check("forged signature rejected", (await a.req("POST", "/api/payments/verify", { ...verifyBody(co.json.orderId, payId), razorpay_signature: "0".repeat(64) })).code === 400);
  const ok = await a.req("POST", "/api/payments/verify", verifyBody(co.json.orderId, payId));
  check("verify succeeds", ok.code < 300 && ok.json?.status === "paid" && ok.json?.planId === yearly.json.id, ok.text);
  const sub = await prisma.subscription.findFirst({ where: { userId: ids.a } });
  check("subscription created for 365 days", sub && sub.status === "ACTIVE" && sub.plan === `${TAG} Yearly` && Math.abs(sub.endsAt.getTime() - sub.startsAt.getTime() - 365 * DAY) < 1000);
  check("no per-series entitlement was needed", (await prisma.entitlement.count({ where: { userId: ids.a } })) === 0);
  check("student can now open and start the paid test", !gated(await a.req("GET", `/tests/${first.test.id}/instructions`)) && (await a.req("POST", `/api/tests/${first.test.id}/attempts`)).code < 300);
  check("another student is still locked out", gated(await b.req("GET", `/tests/${first.test.id}/instructions`)));
  const later = await makeSeries("later", 79900);
  check("a series added AFTER buying is unlocked too", !gated(await a.req("GET", `/tests/${later.test.id}/instructions`)) && gated(await b.req("GET", `/tests/${later.test.id}/instructions`)));
  check("series page says it is included in the pass", (await a.req("GET", `/series/${later.series.slug}`)).text.includes("Included in your All-Access Pass"));
  const dup = await webhook(a, "payment.captured", payEntity(co.json.orderId, payId, 99900));
  check("webhook replay does not create a second pass", dup.code === 200 && (await prisma.subscription.count({ where: { userId: ids.a } })) === 1, dup.text);
  check("dashboard shows the active pass", (await a.req("GET", "/dashboard")).text.includes("All-Access Pass active"));
  const pp = await a.req("GET", "/dashboard/purchases");
  check("purchases page lists the pass with a receipt", pp.text.includes(`${TAG} Yearly`) && pp.text.includes("All-Access Pass") && pp.text.includes("Receipt"));
  const rc = await a.req("GET", `/receipts/${row.id}`);
  check("receipt names the pass", rc.code === 200 && rc.text.includes("(All-Access Pass)"), String(rc.code));
  check("pricing page shows the active pass", (await a.req("GET", "/pricing")).text.includes("Every test series is unlocked"));

  section("Buying again");
  check("cannot buy another pass while 365 days remain", (await a.req("POST", `/api/plans/${life.json.id}/checkout`)).code === 409);
  check("cannot buy an individual series the pass already includes", (await a.req("POST", `/api/series/${later.series.id}/checkout`)).code === 409);
  await prisma.subscription.update({ where: { id: sub.id }, data: { endsAt: new Date(Date.now() + 5 * DAY) } });
  const co2 = await a.req("POST", `/api/plans/${yearly.json.id}/checkout`);
  check("renewal allowed in the last 14 days", co2.code === 201, co2.text);
  check("renewal verified", (await a.req("POST", "/api/payments/verify", verifyBody(co2.json.orderId, rid("pay")))).code < 300);
  const subs = await prisma.subscription.findMany({ where: { userId: ids.a }, orderBy: { startsAt: "asc" } });
  check("renewal starts exactly when the current pass ends (no lost days)", subs.length === 2 && subs[1].startsAt.getTime() === subs[0].endsAt.getTime() && Math.abs(subs[1].endsAt.getTime() - subs[1].startsAt.getTime() - 365 * DAY) < 1000);

  section("Lifetime pass");
  const cb = await b.req("POST", `/api/plans/${life.json.id}/checkout`);
  const payB = rid("pay");
  check("lifetime checkout and verify", cb.code === 201 && cb.json.amount === 499900 && (await b.req("POST", "/api/payments/verify", verifyBody(cb.json.orderId, payB))).code < 300);
  const lsub = await prisma.subscription.findFirst({ where: { userId: ids.b } });
  check("lifetime pass has no end date", lsub && lsub.endsAt === null);
  check("lifetime holder unlocks everything", !gated(await b.req("GET", `/tests/${later.test.id}/instructions`)));
  check("lifetime holder cannot buy again", (await b.req("POST", `/api/plans/${yearly.json.id}/checkout`)).code === 409);

  section("Expiry");
  await prisma.subscription.updateMany({ where: { userId: ids.a }, data: { endsAt: new Date(Date.now() - 1000) } });
  check("expired pass no longer unlocks series", gated(await a.req("GET", `/tests/${later.test.id}/instructions`)) && (await a.req("POST", `/api/tests/${later.test.id}/attempts`)).code >= 400);
  check("account and results stay available", (await a.req("GET", "/dashboard")).code === 200);

  section("Refund");
  const payRow = await prisma.payment.findFirst({ where: { razorpayPaymentId: payB } });
  check("plain admin cannot refund", denied(await admin.req("POST", `/api/admin/payments/${payRow.id}/refund`, { reason: "test refund" })));
  const rf = await sup.req("POST", `/api/admin/payments/${payRow.id}/refund`, { reason: "smoke refund" });
  check("super admin refunds the pass in full", rf.code < 300, rf.text);
  check("refund revokes the pass", (await prisma.subscription.findFirst({ where: { userId: ids.b } }))?.status === "REVOKED" && gated(await b.req("GET", `/tests/${later.test.id}/instructions`)));
  check("revoked holder may buy again", (await b.req("POST", `/api/plans/${yearly.json.id}/checkout`)).code === 201);
  check("admin payments page lists the pass purchase", (await sup.req("GET", "/admin/payments")).text.includes("(All-Access Pass)"));

  section("Retire a pass");
  const del = await admin.req("DELETE", `/api/admin/plans/${yearly.json.id}`);
  check("a pass that has been sold is archived, not deleted", del.json?.archived === true && !(await anon.req("GET", "/pricing")).text.includes(`${TAG} Yearly`));
  check("existing buyers keep their records", (await prisma.subscription.count({ where: { userId: ids.a } })) === 2);
  const del2 = await admin.req("DELETE", `/api/admin/plans/${draft.json.id}`);
  check("an unsold draft pass is deleted outright", del2.json?.archived === false);

  await cleanup();
  await redis.quit();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exitCode = 1; }).finally(async () => { await prisma.$disconnect(); fake.close(); });
