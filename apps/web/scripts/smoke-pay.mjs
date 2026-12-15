// Phase 6 payments smoke test. Runs a local stand-in for the Razorpay REST API (Orders + Refunds) so the real
// server code paths (order creation, signature checks, webhooks, refunds) are exercised end to end.
//
// The dev server must be started with matching env, e.g. (PowerShell):
//   $env:RAZORPAY_KEY_ID="rzp_test_local"; $env:RAZORPAY_KEY_SECRET="local_key_secret"; $env:RAZORPAY_WEBHOOK_SECRET="local_wh_secret"
//   $env:RAZORPAY_API_BASE="http://localhost:4010"; npm run dev
//   node scripts/smoke-pay.mjs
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

// ── stand-in Razorpay API ──────────────────────────────────────────────────
const rzp = { orders: [], refunds: [], authOk: true, failNext: false };
const fake = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    const auth = Buffer.from((req.headers.authorization ?? "").replace("Basic ", ""), "base64").toString();
    if (auth !== `${KEY_ID}:${KEY_SECRET}`) { rzp.authOk = false; return send(401, { error: { description: "Authentication failed" } }); }
    const json = body ? JSON.parse(body) : {};
    if (req.method === "POST" && req.url === "/v1/orders") {
      if (rzp.failNext) { rzp.failNext = false; return send(500, { error: { description: "gateway down" } }); }
      const o = { id: rid("order"), amount: json.amount, currency: json.currency, receipt: json.receipt, notes: json.notes, status: "created" };
      rzp.orders.push(o); return send(200, o);
    }
    const m = req.url.match(/^\/v1\/payments\/([^/]+)\/refund$/);
    if (req.method === "POST" && m) {
      const r = { id: rid("rfnd"), payment_id: m[1], amount: json.amount, status: "processed", idem: req.headers["x-refund-idempotency"] };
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

const PW = "Passw0rdX", TAG = "SmokePay", PRICE = 49900;
const ids = {};
async function cleanup() {
  const users = await prisma.user.findMany({ where: { email: { startsWith: "smoke-pay-" } }, select: { id: true } });
  const uid = users.map((u) => u.id);
  const purchases = await prisma.purchase.findMany({ where: { userId: { in: uid } }, select: { id: true } });
  const pids = purchases.map((p) => p.id);
  await prisma.refund.deleteMany({ where: { payment: { purchaseId: { in: pids } } } });
  await prisma.entitlement.deleteMany({ where: { userId: { in: uid } } });
  await prisma.testAttempt.deleteMany({ where: { userId: { in: uid } } });
  await prisma.payment.deleteMany({ where: { purchaseId: { in: pids } } });
  await prisma.purchase.deleteMany({ where: { id: { in: pids } } });
  await prisma.webhookEvent.deleteMany({ where: { id: { startsWith: "evt_smokepay_" } } });
  await prisma.testQuestion.deleteMany({ where: { test: { title: { startsWith: TAG } } } });
  await prisma.test.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.testSeries.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.examination.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.examCategory.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.question.deleteMany({ where: { subject: TAG } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: uid } }, { entityType: "Payment", metadata: { path: ["smoke"], equals: true } }] } });
  await prisma.user.deleteMany({ where: { id: { in: uid } } });
}

async function setup() {
  const hash = await bcrypt.hash(PW, 4), stamp = Date.now();
  for (const [k, role] of [["a", "STUDENT"], ["b", "STUDENT"], ["admin", "ADMIN"], ["super", "SUPER_ADMIN"]]) ids[k] = (await prisma.user.create({ data: { email: `smoke-pay-${k}@example.com`, name: `Pay ${k}`, role, passwordHash: hash } })).id;
  const cat = await prisma.examCategory.create({ data: { slug: `smokepay-${stamp}`, name: `${TAG} Cat`, status: "PUBLISHED" } });
  const exam = await prisma.examination.create({ data: { slug: `smokepay-exam-${stamp}`, name: `${TAG} Exam`, categoryId: cat.id, status: "PUBLISHED" } });
  const mk = (suffix, extra) => prisma.testSeries.create({ data: { examinationId: exam.id, slug: `smokepay-${suffix}-${stamp}`, title: `${TAG} ${suffix}`, status: "PUBLISHED", publishedAt: new Date(), ...extra } });
  const paid = await mk("paid", { isFree: false, pricePaise: PRICE });
  ids.paid = paid.id;
  ids.paidSlug = paid.slug;
  ids.free = (await mk("free", { isFree: true })).id;
  ids.draft = (await mk("draft", { isFree: false, pricePaise: 1000, status: "DRAFT", publishedAt: null })).id;
  ids.limited = (await mk("limited", { isFree: false, pricePaise: 20000, validityDays: 30 })).id;
  const q = await prisma.question.create({ data: { type: "SINGLE_MCQ", statement: `${TAG} q?`, subject: TAG, status: "APPROVED", contentHash: `smokepay-${stamp}`, options: { create: ["A", "B"].map((l, i) => ({ label: l, text: `o${l}`, isCorrect: i === 0, sortOrder: i })) } } });
  const t = await prisma.test.create({ data: { seriesId: paid.id, title: `${TAG} Test`, durationMinutes: 10, totalMarks: 1, defaultMarks: 1, status: "PUBLISHED", publishedAt: new Date(), sections: { create: [{ name: "S", sortOrder: 0 }] } }, include: { sections: true } });
  await prisma.testQuestion.create({ data: { testId: t.id, sectionId: t.sections[0].id, questionId: q.id, sortOrder: 1, marks: 1, negativeMarks: 0 } });
  ids.test = t.id;
}

const webhook = (c, event, payload, { id = rid("evt_smokepay"), sig, secret = WH_SECRET } = {}) => {
  const raw = JSON.stringify({ entity: "event", event, payload });
  return c.req("POST", "/api/webhooks/razorpay", raw, { "x-razorpay-signature": sig ?? hmac(secret, raw), "x-razorpay-event-id": id.startsWith("evt_smokepay_") ? id : `evt_smokepay_${id}` });
};
const payEntity = (orderId, paymentId, amount, extra = {}) => ({ payment: { entity: { id: paymentId, order_id: orderId, amount, method: "upi", status: "captured", ...extra } } });
const verifyBody = (orderId, paymentId, secret = KEY_SECRET) => ({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: hmac(secret, `${orderId}|${paymentId}`) });

async function main() {
  await new Promise((r) => fake.listen(4010, r));
  const redis = new Redis(process.env.REDIS_URL);
  for (const pat of ["rl:login:smoke-pay-*", "rl:api:*pay-*"]) for (const k of await redis.keys(pat)) await redis.del(k);
  await cleanup(); await setup();
  const a = new Client(), b = new Client(), admin = new Client(), sup = new Client(), anon = new Client();
  check("users sign in", (await a.login("smoke-pay-a@example.com", PW))?.role === "STUDENT" && (await b.login("smoke-pay-b@example.com", PW)) && (await admin.login("smoke-pay-admin@example.com", PW))?.role === "ADMIN" && (await sup.login("smoke-pay-super@example.com", PW))?.role === "SUPER_ADMIN");

  section("Checkout");
  check("anonymous checkout -> 401", (await anon.req("POST", `/api/series/${ids.paid}/checkout`)).code === 401);
  check("free series -> 400", (await a.req("POST", `/api/series/${ids.free}/checkout`)).code === 400);
  check("draft series -> 404", (await a.req("POST", `/api/series/${ids.draft}/checkout`)).code === 404);
  check("unknown series -> 404", (await a.req("POST", `/api/series/nope/checkout`)).code === 404);
  const co = await a.req("POST", `/api/series/${ids.paid}/checkout`, { amount: 1, amountPaise: 1 }); // client-sent amount must be ignored
  check("checkout 201 with order, key id and DB price", co.code === 201 && co.json.amount === PRICE && co.json.keyId === KEY_ID && /^order_/.test(co.json.orderId), co.text);
  check("provider was asked for the DB price (not the client's)", rzp.orders.at(-1)?.amount === PRICE && rzp.orders.at(-1).notes.userId === ids.a);
  check("provider call carried valid Basic credentials", rzp.authOk);
  check("key SECRET never sent to the browser", !co.text.includes(KEY_SECRET) && !co.text.includes(WH_SECRET));
  const co2 = await a.req("POST", `/api/series/${ids.paid}/checkout`);
  check("repeat checkout reuses the same open order", co2.json?.orderId === co.json.orderId && (await prisma.purchase.count({ where: { userId: ids.a, seriesId: ids.paid } })) === 1);
  rzp.failNext = true;
  const bad = await b.req("POST", `/api/series/${ids.paid}/checkout`);
  check("provider outage -> 502, purchase marked FAILED, nothing granted", bad.code === 502 && (await prisma.purchase.count({ where: { userId: ids.b, status: "FAILED" } })) === 1);

  section("Verify (browser callback)");
  const order = co.json.orderId, payId = rid("pay");
  const noSig = await a.req("POST", "/api/payments/verify", { ...verifyBody(order, payId), razorpay_signature: "0".repeat(64) });
  check("wrong signature -> 400, no access granted", noSig.code === 400 && (await prisma.entitlement.count({ where: { userId: ids.a } })) === 0, noSig.text);
  check("non-hex 64-char signature -> 400 (not a 500)", (await a.req("POST", "/api/payments/verify", { ...verifyBody(order, payId), razorpay_signature: "z".repeat(64) })).code === 400);
  check("signature made with another secret -> 400", (await a.req("POST", "/api/payments/verify", verifyBody(order, payId, "attacker-secret"))).code === 400);
  check("malformed body -> 400", (await a.req("POST", "/api/payments/verify", { razorpay_order_id: "x" })).code === 400);
  check("another student cannot verify my order -> 404", (await b.req("POST", "/api/payments/verify", verifyBody(order, payId))).code === 404);
  check("anonymous verify -> 401", (await anon.req("POST", "/api/payments/verify", verifyBody(order, payId))).code === 401);
  check("still no access before a valid verify", (await a.req("POST", `/api/tests/${ids.test}/attempts`)).code >= 400);
  const ok = await a.req("POST", "/api/payments/verify", verifyBody(order, payId));
  check("valid signature -> 201 paid", ok.code === 201 && ok.json.status === "paid", ok.text);
  const pay1 = await prisma.payment.findUnique({ where: { razorpayOrderId: order }, include: { purchase: true } });
  check("payment CAPTURED, purchase COMPLETED, receipt TM-YYYY-########", pay1.status === "CAPTURED" && pay1.purchase.status === "COMPLETED" && /^TM-\d{4}-\d{8}$/.test(pay1.purchase.receiptNo ?? ""), pay1.purchase.receiptNo);
  const ent = await prisma.entitlement.findFirst({ where: { userId: ids.a, seriesId: ids.paid } });
  check("lifetime entitlement ACTIVE (no expiry)", ent?.status === "ACTIVE" && ent.expiresAt === null);
  const again = await a.req("POST", "/api/payments/verify", verifyBody(order, payId));
  check("replayed verify is idempotent", again.code === 201 && (await prisma.entitlement.count({ where: { userId: ids.a } })) === 1 && (await prisma.purchase.findUnique({ where: { id: pay1.purchaseId } })).receiptNo === pay1.purchase.receiptNo);
  check("paid test can now be started", (await a.req("POST", `/api/tests/${ids.test}/attempts`)).code === 201);
  check("a second checkout for an owned series -> 409", (await a.req("POST", `/api/series/${ids.paid}/checkout`)).code === 409);

  section("Webhook security");
  const wbody = payEntity("order_x", "pay_x", 100);
  check("missing signature -> 401", (await webhook(anon, "payment.captured", wbody, { sig: "" })).code === 401);
  check("signature from wrong secret -> 401", (await webhook(anon, "payment.captured", wbody, { secret: "nope" })).code === 401);
  const raw = JSON.stringify({ event: "payment.captured", payload: wbody });
  const tampered = await anon.req("POST", "/api/webhooks/razorpay", raw + " ", { "x-razorpay-signature": hmac(WH_SECRET, raw), "x-razorpay-event-id": "evt_smokepay_t" });
  check("body modified after signing -> 401", tampered.code === 401);
  const noId = await anon.req("POST", "/api/webhooks/razorpay", raw, { "x-razorpay-signature": hmac(WH_SECRET, raw) });
  check("valid signature but no event id -> 400", noId.code === 400);
  check("signed event for an unknown order is accepted and ignored", (await webhook(anon, "payment.captured", wbody)).json?.result === "ignored");

  section("Webhook-only completion (buyer closed the tab) + replay");
  const cb = await b.req("POST", `/api/series/${ids.paid}/checkout`);
  const payB = rid("pay"), evtB = rid("e1");
  const w1 = await webhook(anon, "payment.captured", payEntity(cb.json.orderId, payB, PRICE), { id: evtB });
  check("captured webhook grants access without the browser", w1.code === 200 && (await prisma.entitlement.count({ where: { userId: ids.b, status: "ACTIVE" } })) === 1, w1.text);
  const w2 = await webhook(anon, "payment.captured", payEntity(cb.json.orderId, payB, PRICE), { id: evtB });
  check("same event id delivered again -> duplicate, no double processing", w2.json?.result === "duplicate");
  const w3 = await webhook(anon, "order.paid", payEntity(cb.json.orderId, payB, PRICE), { id: rid("e2") });
  check("different event for the same payment is harmless", w3.code === 200 && (await prisma.entitlement.count({ where: { userId: ids.b } })) === 1);
  const vb = await b.req("POST", "/api/payments/verify", verifyBody(cb.json.orderId, payB));
  check("browser verify after webhook is a no-op success", vb.code === 201);
  check("exactly one 'payment.captured' audit entry for that payment", (await prisma.auditLog.count({ where: { action: "payment.captured", entityType: "Payment", entityId: (await prisma.payment.findUnique({ where: { razorpayOrderId: cb.json.orderId } })).id } })) === 1);

  section("Race: verify x4 + webhook x2 at once");
  const lim = await a.req("POST", `/api/series/${ids.limited}/checkout`), payL = rid("pay");
  const results = await Promise.all([
    ...Array.from({ length: 4 }, () => a.req("POST", "/api/payments/verify", verifyBody(lim.json.orderId, payL))),
    webhook(anon, "payment.captured", payEntity(lim.json.orderId, payL, 20000), { id: rid("r1") }),
    webhook(anon, "order.paid", payEntity(lim.json.orderId, payL, 20000), { id: rid("r2") }),
  ]);
  check("all concurrent calls succeed", results.every((r) => r.code === 200 || r.code === 201), results.map((r) => r.code).join(","));
  const pl = await prisma.payment.findUnique({ where: { razorpayOrderId: lim.json.orderId }, include: { purchase: true } });
  check("one capture, one receipt, one entitlement", pl.status === "CAPTURED" && (await prisma.auditLog.count({ where: { action: "payment.captured", entityId: pl.id } })) === 1 && (await prisma.entitlement.count({ where: { userId: ids.a, seriesId: ids.limited } })) === 1);
  const entL = await prisma.entitlement.findFirst({ where: { userId: ids.a, seriesId: ids.limited } });
  check("time-limited series expires ~30 days out", !!entL?.expiresAt && Math.abs(entL.expiresAt.getTime() - (Date.now() + 30 * 86400000)) < 3600_000);

  section("Amount tampering & failures");
  const cm = await admin.req("POST", `/api/series/${ids.paid}/checkout`), payM = rid("pay");
  const mm = await webhook(anon, "payment.captured", payEntity(cm.json.orderId, payM, 100), { id: rid("m1") });
  const pm = await prisma.payment.findUnique({ where: { razorpayOrderId: cm.json.orderId } });
  check("webhook amount != order amount -> NOT fulfilled, flagged", pm.status !== "CAPTURED" && /mismatch/i.test(pm.failureReason ?? "") && (await prisma.entitlement.count({ where: { userId: ids.admin } })) === 0, JSON.stringify(mm.json));
  await webhook(anon, "payment.failed", { payment: { entity: { id: rid("pay"), order_id: cm.json.orderId, amount: PRICE, error_description: "Card declined" } } }, { id: rid("f1") });
  check("payment.failed marks the payment FAILED with a reason", (await prisma.payment.findUnique({ where: { razorpayOrderId: cm.json.orderId } })).status === "FAILED");
  const retry = await admin.req("POST", "/api/payments/verify", verifyBody(cm.json.orderId, payM));
  check("a successful retry on the same order after a failure still completes", retry.code === 201 && (await prisma.entitlement.count({ where: { userId: ids.admin, status: "ACTIVE" } })) === 1, retry.text);
  await webhook(anon, "payment.failed", { payment: { entity: { id: rid("pay"), order_id: cm.json.orderId, amount: PRICE, error_description: "late failure" } } }, { id: rid("f2") });
  check("a late 'failed' event never downgrades a captured payment", (await prisma.payment.findUnique({ where: { razorpayOrderId: cm.json.orderId } })).status === "CAPTURED");

  section("Refunds");
  const payRow = await prisma.payment.findUnique({ where: { razorpayOrderId: order } });
  check("plain admin cannot refund", denied(await admin.req("POST", `/api/admin/payments/${payRow.id}/refund`, { amountPaise: 100, reason: "test refund" })));
  check("student cannot refund", denied(await a.req("POST", `/api/admin/payments/${payRow.id}/refund`, { amountPaise: 100, reason: "test refund" })));
  check("refund needs a reason -> 400", (await sup.req("POST", `/api/admin/payments/${payRow.id}/refund`, { amountPaise: 100 })).code === 400);
  check("over-refund -> 400", (await sup.req("POST", `/api/admin/payments/${payRow.id}/refund`, { amountPaise: PRICE + 1, reason: "too much" })).code === 400);
  const part = await sup.req("POST", `/api/admin/payments/${payRow.id}/refund`, { amountPaise: 10000, reason: "goodwill partial" });
  check("partial refund 201 and sent to provider", part.code === 201 && rzp.refunds.at(-1)?.amount === 10000 && rzp.refunds.at(-1).payment_id === payId, part.text);
  const p2 = await prisma.payment.findUnique({ where: { id: payRow.id } });
  check("payment PARTIALLY_REFUNDED (100.00 of 499.00), access kept", p2.status === "PARTIALLY_REFUNDED" && p2.refundedPaise === 10000 && (await prisma.entitlement.findFirst({ where: { userId: ids.a, seriesId: ids.paid } })).status === "ACTIVE");
  const dupEvt = await webhook(anon, "refund.processed", { refund: { entity: { id: part.json.refundId, payment_id: payId, amount: 10000, status: "processed" } } }, { id: rid("rf1") });
  check("refund webhook for the same refund id does not double count", dupEvt.code === 200 && (await prisma.payment.findUnique({ where: { id: payRow.id } })).refundedPaise === 10000 && (await prisma.refund.count({ where: { paymentId: payRow.id } })) === 1);
  const full = await sup.req("POST", `/api/admin/payments/${payRow.id}/refund`, { reason: "refund the rest" });
  check("refunding the remainder (default amount) succeeds", full.code === 201 && full.json.amountPaise === PRICE - 10000, full.text);
  const p3 = await prisma.payment.findUnique({ where: { id: payRow.id }, include: { purchase: true } });
  check("fully refunded: payment REFUNDED, purchase REFUNDED, access REVOKED", p3.status === "REFUNDED" && p3.refundedPaise === PRICE && p3.purchase.status === "REFUNDED" && (await prisma.entitlement.findFirst({ where: { userId: ids.a, seriesId: ids.paid } })).status === "REVOKED");
  check("revoked user can no longer start the paid test", (await a.req("POST", `/api/tests/${ids.test}/attempts`)).code >= 400);
  check("nothing left to refund -> 409", (await sup.req("POST", `/api/admin/payments/${payRow.id}/refund`, { amountPaise: 100, reason: "again" })).code === 409);
  const rb = await b.req("POST", `/api/series/${ids.paid}/checkout`);
  check("buyer B is unaffected by A's refund (still owns) -> 409 on re-buy", rb.code === 409);
  const reb = await a.req("POST", `/api/series/${ids.paid}/checkout`);
  check("after a full refund the student may buy again", reb.code === 201 && reb.json.orderId !== order, reb.text);
  const payR = rid("pay");
  await a.req("POST", "/api/payments/verify", verifyBody(reb.json.orderId, payR));
  check("re-purchase restores access", (await prisma.entitlement.findFirst({ where: { userId: ids.a, seriesId: ids.paid } })).status === "ACTIVE");

  section("Pages & data exposure");
  const purchases = await a.req("GET", "/dashboard/purchases");
  check("My purchases page renders with receipts", purchases.code === 200 && /TM-\d{4}-\d{8}/.test(purchases.text) && /SmokePay paid/.test(purchases.text), String(purchases.code));
  const rc = (await prisma.purchase.findFirst({ where: { userId: ids.a, status: "COMPLETED", seriesId: ids.paid } })).id;
  const receipt = await a.req("GET", `/receipts/${rc}`);
  check("receipt page renders for the buyer", receipt.code === 200 && /Payment receipt/.test(receipt.text) && /SmokePay paid/.test(receipt.text), String(receipt.code));
  check("another student gets 404 for my receipt", (await b.req("GET", `/receipts/${rc}`)).code === 404);
  check("anonymous receipt request is redirected", (await anon.req("GET", `/receipts/${rc}`)).code >= 300);
  const ap = await sup.req("GET", "/admin/payments");
  check("super admin payments page renders with revenue stats", ap.code === 200 && /Net revenue/.test(ap.text), String(ap.code));
  check("super admin payments API lists payments", (await sup.req("GET", "/api/admin/payments")).json?.items?.length > 0);
  const adp = await admin.req("GET", "/admin/payments");
  check("plain admin cannot open payments page", adp.code !== 200 || !/Net revenue/.test(adp.text), String(adp.code));
  check("plain admin cannot list payments", denied(await admin.req("GET", "/api/admin/payments")));
  const aho = await admin.req("GET", "/admin");
  check("plain admin overview hides revenue", aho.code === 200 && !/Total revenue/.test(aho.text) && !/Recent transactions/.test(aho.text));
  check("student cannot list payments", denied(await a.req("GET", "/api/admin/payments")));
  const series = await a.req("GET", `/series/${ids.paidSlug}`);
  check("series page never contains the key secret", !series.text.includes(KEY_SECRET) && !series.text.includes(WH_SECRET));

  await cleanup();
  fake.close(); await redis.quit(); await prisma.$disconnect();
  console.log(`\nPassed: ${pass}  Failed: ${fail}`);
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error("UNEXPECTED:", e); try { await cleanup(); } catch { /* ignore */ } fake.close(); process.exit(1); });
