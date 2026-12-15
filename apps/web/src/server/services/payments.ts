import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { audit } from "@/lib/audit";
import { AppError, badRequest, conflict, notFound, page } from "@/lib/api/http";
import { createOrder, createRefund, requireConfigured, type RzpRefund } from "@/lib/razorpay";
import { formatReceiptNo, verifyCheckoutSignature } from "@/lib/razorpay-sig";
import { checkCanBuyPass, passEnd, passStart, repackPasses } from "@/lib/pass-rules";
import { hasActivePass, myLivePasses } from "@/server/services/passes";

type Actor = { id: string; role?: string };
const PENDING_REUSE_MS = 45 * 60_000;

// ─────────────────────────── checkout ───────────────────────────

/** Create (or reuse) a Razorpay order for a series. The amount ALWAYS comes from our database. */
export async function createCheckout(actor: Actor, seriesId: string) {
  const { keyId } = requireConfigured();
  const series = await prisma.testSeries.findFirst({ where: { id: seriesId, status: "PUBLISHED" }, select: { id: true, title: true, isFree: true, pricePaise: true, currency: true } });
  if (!series) throw notFound("Test series");
  if (series.isFree || series.pricePaise <= 0) throw badRequest("This series is free - no payment needed");
  if (series.currency !== "INR") throw badRequest("Unsupported currency");

  const now = new Date();
  const owned = await prisma.entitlement.findFirst({ where: { userId: actor.id, seriesId, status: "ACTIVE", OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } });
  if (owned) throw conflict("You already have access to this series");
  if (await hasActivePass(actor.id, now)) throw conflict("Your All-Access Pass already includes this series");

  // Reuse a recent unpaid order so repeated clicks / retries don't litter Razorpay with orders.
  const reusable = await prisma.payment.findFirst({
    where: { status: "CREATED", amountPaise: series.pricePaise, createdAt: { gt: new Date(now.getTime() - PENDING_REUSE_MS) }, purchase: { userId: actor.id, seriesId, status: "PENDING" } },
    orderBy: { createdAt: "desc" }, select: { razorpayOrderId: true, purchaseId: true },
  });
  if (reusable) return checkoutPayload(keyId, reusable.razorpayOrderId, reusable.purchaseId, series.pricePaise, series.title);

  const purchase = await prisma.purchase.create({ data: { userId: actor.id, seriesId, amountPaise: series.pricePaise, currency: "INR" }, select: { id: true } });
  let order;
  try {
    order = await createOrder({ amountPaise: series.pricePaise, receipt: purchase.id, notes: { purchaseId: purchase.id, seriesId, userId: actor.id } });
  } catch (e) {
    await prisma.purchase.update({ where: { id: purchase.id }, data: { status: "FAILED" } });
    throw e;
  }
  if (order.amount !== series.pricePaise) { // paranoia: provider must echo our amount
    await prisma.purchase.update({ where: { id: purchase.id }, data: { status: "FAILED" } });
    throw new AppError(502, "Payment provider returned an unexpected amount", "gateway_error");
  }
  await prisma.payment.create({ data: { purchaseId: purchase.id, amountPaise: series.pricePaise, razorpayOrderId: order.id } });
  await audit(actor.id, "purchase.create", "Purchase", purchase.id, { seriesId, amountPaise: series.pricePaise });
  return checkoutPayload(keyId, order.id, purchase.id, series.pricePaise, series.title);
}

const checkoutPayload = (keyId: string, orderId: string, purchaseId: string, amount: number, title: string) =>
  ({ keyId, orderId, purchaseId, amount, currency: "INR" as const, name: "TestMaster", description: title });

/** Create (or reuse) a Razorpay order for an All-Access Pass. Price and duration ALWAYS come from our database. */
export async function createPassCheckout(actor: Actor, planId: string) {
  const { keyId } = requireConfigured();
  const plan = await prisma.accessPlan.findFirst({ where: { id: planId, status: "PUBLISHED" }, select: { id: true, name: true, pricePaise: true, currency: true } });
  if (!plan) throw notFound("Pass");
  if (plan.pricePaise < 100) throw badRequest("This pass is not available for purchase");
  if (plan.currency !== "INR") throw badRequest("Unsupported currency");

  const now = new Date();
  const can = checkCanBuyPass(await myLivePasses(actor.id, now), now);
  if (!can.ok) throw conflict(can.reason);

  const reusable = await prisma.payment.findFirst({
    where: { status: "CREATED", amountPaise: plan.pricePaise, createdAt: { gt: new Date(now.getTime() - PENDING_REUSE_MS) }, purchase: { userId: actor.id, planId, status: "PENDING" } },
    orderBy: { createdAt: "desc" }, select: { razorpayOrderId: true, purchaseId: true },
  });
  if (reusable) return checkoutPayload(keyId, reusable.razorpayOrderId, reusable.purchaseId, plan.pricePaise, plan.name);

  const purchase = await prisma.purchase.create({ data: { userId: actor.id, planId, amountPaise: plan.pricePaise, currency: "INR" }, select: { id: true } });
  let order;
  try {
    order = await createOrder({ amountPaise: plan.pricePaise, receipt: purchase.id, notes: { purchaseId: purchase.id, planId, userId: actor.id } });
  } catch (e) {
    await prisma.purchase.update({ where: { id: purchase.id }, data: { status: "FAILED" } });
    throw e;
  }
  if (order.amount !== plan.pricePaise) {
    await prisma.purchase.update({ where: { id: purchase.id }, data: { status: "FAILED" } });
    throw new AppError(502, "Payment provider returned an unexpected amount", "gateway_error");
  }
  await prisma.payment.create({ data: { purchaseId: purchase.id, amountPaise: plan.pricePaise, razorpayOrderId: order.id } });
  await audit(actor.id, "purchase.create", "Purchase", purchase.id, { planId, amountPaise: plan.pricePaise });
  return checkoutPayload(keyId, order.id, purchase.id, plan.pricePaise, plan.name);
}

// ─────────────────────────── fulfilment (shared by verify + webhook) ───────────────────────────

export type FulfilResult = "fulfilled" | "already" | "mismatch" | "unknown_order";

/**
 * Mark an order paid and grant access. Idempotent and race-safe: the payment row is locked, so the browser
 * verify call and the webhook can arrive in any order or concurrently and exactly one does the work.
 */
export async function fulfilOrder(p: { orderId: string; paymentId: string; amountPaise: number; method?: string | null; signature?: string; source: "verify" | "webhook" }): Promise<FulfilResult> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM payments WHERE "razorpayOrderId" = ${p.orderId} FOR UPDATE`;
    if (!locked[0]) return "unknown_order";
    const pay = await tx.payment.findUniqueOrThrow({ where: { id: locked[0].id }, include: { purchase: { include: { series: { select: { validityDays: true } }, plan: { select: { id: true, name: true, durationDays: true } } } } } });

    if (pay.amountPaise !== p.amountPaise) {
      await tx.payment.update({ where: { id: pay.id }, data: { failureReason: `Amount mismatch: expected ${pay.amountPaise}, provider reported ${p.amountPaise}` } });
      await audit(null, "payment.amount_mismatch", "Payment", pay.id, { expected: pay.amountPaise, got: p.amountPaise, source: p.source }, tx);
      return "mismatch";
    }
    if (pay.status === "CAPTURED" || pay.status === "REFUNDED" || pay.status === "PARTIALLY_REFUNDED") {
      return "already";
    }
    const taken = await tx.payment.findUnique({ where: { razorpayPaymentId: p.paymentId }, select: { id: true } });
    if (taken && taken.id !== pay.id) return "mismatch"; // same provider payment id claimed by another order: never fulfil

    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('receipt_seq')`;
    const receiptNo = formatReceiptNo(new Date().getUTCFullYear(), nextval);
    await tx.payment.update({ where: { id: pay.id }, data: { status: "CAPTURED", razorpayPaymentId: p.paymentId, razorpaySignature: p.signature ?? null, method: p.method ?? null, failureReason: null } });
    await tx.purchase.update({ where: { id: pay.purchaseId }, data: { status: "COMPLETED", receiptNo } });
    if (pay.purchase.plan) {
      // All-Access Pass: queue it after any pass still running (renewals), otherwise start now.
      const now = new Date();
      const rows = await tx.subscription.findMany({ where: { userId: pay.purchase.userId, status: "ACTIVE" }, select: { status: true, startsAt: true, endsAt: true } });
      const startsAt = passStart(rows, now);
      await tx.subscription.create({ data: { userId: pay.purchase.userId, planId: pay.purchase.plan.id, purchaseId: pay.purchaseId, plan: pay.purchase.plan.name, status: "ACTIVE", startsAt, endsAt: passEnd(startsAt, pay.purchase.plan.durationDays) } });
    } else if (pay.purchase.seriesId) {
      const days = pay.purchase.series?.validityDays;
      const expiresAt = days ? new Date(Date.now() + days * 86_400_000) : null;
      await tx.entitlement.upsert({
        where: { userId_seriesId: { userId: pay.purchase.userId, seriesId: pay.purchase.seriesId } },
        create: { userId: pay.purchase.userId, seriesId: pay.purchase.seriesId, purchaseId: pay.purchaseId, expiresAt },
        update: { status: "ACTIVE", purchaseId: pay.purchaseId, grantedAt: new Date(), revokedAt: null, expiresAt },
      });
    }
    await audit(pay.purchase.userId, "payment.captured", "Payment", pay.id, { source: p.source, receiptNo, amountPaise: pay.amountPaise }, tx);
    return "fulfilled";
  });
}

/** Called by the browser after Razorpay Checkout succeeds. The signature proves the payment/order pair is genuine. */
export async function verifyPayment(actor: Actor, body: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
  const { keySecret } = requireConfigured();
  const pay = await prisma.payment.findUnique({ where: { razorpayOrderId: body.razorpay_order_id }, include: { purchase: { select: { userId: true, seriesId: true, planId: true } } } });
  if (!pay || pay.purchase.userId !== actor.id) throw notFound("Order"); // never reveal other users' orders
  if (!verifyCheckoutSignature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature, keySecret)) {
    await audit(actor.id, "payment.bad_signature", "Payment", pay.id, { paymentId: body.razorpay_payment_id });
    throw new AppError(400, "Payment signature could not be verified", "bad_signature");
  }
  const r = await fulfilOrder({ orderId: body.razorpay_order_id, paymentId: body.razorpay_payment_id, amountPaise: pay.amountPaise, signature: body.razorpay_signature, source: "verify" });
  if (r === "mismatch") throw conflict("This payment could not be matched to the order. Contact support with your payment id.");
  return { status: "paid" as const, seriesId: pay.purchase.seriesId, planId: pay.purchase.planId, purchaseId: pay.purchaseId };
}

// ─────────────────────────── refunds ───────────────────────────

/** Record a refund (idempotent by Razorpay refund id) and revoke access when the payment is fully refunded. */
export async function applyRefund(refund: { id: string; paymentRzpId: string; amountPaise: number; status: string }, meta: { reason?: string; actorId?: string } = {}) {
  return prisma.$transaction(async (tx) => {
    const found = await tx.payment.findUnique({ where: { razorpayPaymentId: refund.paymentRzpId }, select: { id: true } });
    if (!found) return "unknown_payment" as const;
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${found.id} FOR UPDATE`;
    const pay = await tx.payment.findUniqueOrThrow({ where: { id: found.id }, include: { purchase: true } });
    await tx.refund.upsert({
      where: { id: refund.id },
      create: { id: refund.id, paymentId: pay.id, amountPaise: refund.amountPaise, status: refund.status, reason: meta.reason ?? null, initiatedBy: meta.actorId ?? null },
      update: { status: refund.status, amountPaise: refund.amountPaise },
    });
    const agg = await tx.refund.aggregate({ where: { paymentId: pay.id, status: { not: "failed" } }, _sum: { amountPaise: true } });
    const refunded = Math.min(agg._sum.amountPaise ?? 0, pay.amountPaise);
    const full = refunded >= pay.amountPaise;
    await tx.payment.update({ where: { id: pay.id }, data: { refundedPaise: refunded, status: full ? "REFUNDED" : refunded > 0 ? "PARTIALLY_REFUNDED" : pay.status } });
    if (full) {
      await tx.purchase.update({ where: { id: pay.purchaseId }, data: { status: "REFUNDED" } });
      await tx.entitlement.updateMany({ where: { purchaseId: pay.purchaseId, status: "ACTIVE" }, data: { status: "REVOKED", revokedAt: new Date() } });
      const revoked = await tx.subscription.updateMany({ where: { purchaseId: pay.purchaseId, status: "ACTIVE" }, data: { status: "REVOKED" } });
      if (revoked.count > 0) {
        // close the gap a revoked pass leaves, so a queued renewal starts straight away
        const rest = await tx.subscription.findMany({ where: { userId: pay.purchase.userId, status: "ACTIVE" }, select: { id: true, startsAt: true, endsAt: true } });
        for (const c of repackPasses(rest, new Date())) await tx.subscription.update({ where: { id: c.id }, data: { startsAt: c.startsAt, endsAt: c.endsAt } });
      }
    }
    await audit(meta.actorId ?? null, "payment.refund", "Payment", pay.id, { refundId: refund.id, amountPaise: refund.amountPaise, totalRefunded: refunded, full, status: refund.status }, tx);
    return "applied" as const;
  });
}

export async function adminRefund(actor: Actor, paymentId: string, input: { amountPaise?: number; reason: string }) {
  const pay = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true, status: true, amountPaise: true, refundedPaise: true, razorpayPaymentId: true } });
  if (!pay) throw notFound("Payment");
  if (!pay.razorpayPaymentId || !["CAPTURED", "PARTIALLY_REFUNDED"].includes(pay.status)) throw conflict("Only captured payments can be refunded");
  const remaining = pay.amountPaise - pay.refundedPaise;
  const amount = input.amountPaise ?? remaining;
  if (amount <= 0 || amount > remaining) throw badRequest(`Refund must be between 1 paise and the remaining ${remaining} paise`);
  const rzp = await createRefund(pay.razorpayPaymentId, amount, { reason: input.reason.slice(0, 200), by: actor.id }, `${pay.id}:${pay.refundedPaise}:${amount}`);
  await applyRefund({ id: rzp.id, paymentRzpId: pay.razorpayPaymentId, amountPaise: rzp.amount, status: rzp.status }, { reason: input.reason, actorId: actor.id });
  return { refundId: rzp.id, amountPaise: rzp.amount, status: rzp.status };
}

// ─────────────────────────── webhooks ───────────────────────────

type Entity<T> = { entity: T };
type RzpPayment = { id: string; order_id?: string; amount: number; method?: string; error_description?: string };
type WebhookPayload = {
  event: string;
  payload: { payment?: Entity<RzpPayment>; order?: Entity<{ id: string; amount_paid?: number }>; refund?: Entity<RzpRefund> };
};

/**
 * Store-then-process, deduplicated by Razorpay's event id. Returns "duplicate" for already-processed deliveries.
 * Throws on processing errors so the route answers 5xx and Razorpay redelivers (processedAt stays null).
 */
export async function handleWebhook(eventId: string, rawBody: string): Promise<"processed" | "duplicate" | "ignored"> {
  const body = JSON.parse(rawBody) as WebhookPayload;
  try {
    await prisma.webhookEvent.create({ data: { id: eventId, event: body.event, payload: body as unknown as Prisma.InputJsonValue } });
  } catch (e) {
    const row = await prisma.webhookEvent.findUnique({ where: { id: eventId }, select: { processedAt: true } });
    if (row?.processedAt) return "duplicate";
    if (!row) throw e;
    // stored but never finished (earlier crash/5xx): fall through and process again
  }

  const pay = body.payload.payment?.entity;
  let outcome: "processed" | "ignored" = "processed";
  switch (body.event) {
    case "payment.captured":
    case "order.paid": {
      const orderId = pay?.order_id ?? body.payload.order?.entity.id;
      if (!pay || !orderId) { outcome = "ignored"; break; }
      const r = await fulfilOrder({ orderId, paymentId: pay.id, amountPaise: pay.amount, method: pay.method, source: "webhook" });
      if (r === "unknown_order") outcome = "ignored";
      break;
    }
    case "payment.failed": {
      if (!pay?.order_id) { outcome = "ignored"; break; }
      // never downgrade a captured payment; a later successful retry on the same order is still allowed
      await prisma.payment.updateMany({ where: { razorpayOrderId: pay.order_id, status: { in: ["CREATED", "PENDING", "FAILED"] } }, data: { status: "FAILED", failureReason: (pay.error_description ?? "Payment failed").slice(0, 300) } });
      break;
    }
    case "refund.created":
    case "refund.processed":
    case "refund.failed": {
      const rf = body.payload.refund?.entity;
      if (!rf) { outcome = "ignored"; break; }
      const status = body.event === "refund.failed" ? "failed" : body.event === "refund.processed" ? "processed" : rf.status ?? "created";
      const r = await applyRefund({ id: rf.id, paymentRzpId: rf.payment_id, amountPaise: rf.amount, status });
      if (r === "unknown_payment") outcome = "ignored";
      break;
    }
    default:
      outcome = "ignored";
  }
  await prisma.webhookEvent.update({ where: { id: eventId }, data: { processedAt: new Date() } });
  return outcome;
}

// ─────────────────────────── reads ───────────────────────────

export async function listMyPurchases(userId: string) {
  const rows = await prisma.purchase.findMany({
    where: { userId, status: { in: ["COMPLETED", "REFUNDED"] } }, orderBy: { createdAt: "desc" }, take: 50,
    select: { id: true, status: true, amountPaise: true, receiptNo: true, createdAt: true, series: { select: { title: true, slug: true } }, plan: { select: { name: true, durationDays: true } }, payments: { select: { refundedPaise: true, method: true } } },
  });
  return rows.map((r) => ({ id: r.id, status: r.status, amountPaise: r.amountPaise, receiptNo: r.receiptNo, createdAt: r.createdAt, kind: r.plan ? ("pass" as const) : ("series" as const), seriesTitle: r.series?.title ?? r.plan?.name ?? "Purchase", seriesSlug: r.series?.slug ?? null, durationDays: r.plan?.durationDays ?? null, refundedPaise: r.payments.reduce((a, p) => a + p.refundedPaise, 0) }));
}

/** Receipt data. Only the buyer (or staff) may see it; anyone else gets 404. */
export async function getReceipt(viewer: { id: string; role: string }, purchaseId: string) {
  const p = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, userId: true, status: true, amountPaise: true, currency: true, receiptNo: true, createdAt: true, updatedAt: true,
      user: { select: { name: true, email: true } }, series: { select: { title: true, validityDays: true } }, plan: { select: { name: true, durationDays: true } },
      payments: { where: { status: { in: ["CAPTURED", "REFUNDED", "PARTIALLY_REFUNDED"] } }, take: 1, select: { razorpayPaymentId: true, method: true, refundedPaise: true } } },
  });
  const staff = viewer.role === "ADMIN" || viewer.role === "SUPER_ADMIN";
  if (!p || !p.receiptNo || (p.userId !== viewer.id && !staff)) throw notFound("Receipt");
  const pay = p.payments[0];
  return { id: p.id, receiptNo: p.receiptNo, issuedAt: p.updatedAt, amountPaise: p.amountPaise, status: p.status, customer: p.user.name ?? p.user.email, email: p.user.email, item: p.series?.title ?? (p.plan ? `${p.plan.name} (All-Access Pass)` : "Purchase"), validityDays: p.series ? p.series.validityDays : (p.plan?.durationDays ?? null), paymentId: pay?.razorpayPaymentId ?? null, method: pay?.method ?? null, refundedPaise: pay?.refundedPaise ?? 0 };
}

export async function listPayments(p: { page: number; pageSize: number; status?: Prisma.PaymentWhereInput["status"] }) {
  const where: Prisma.PaymentWhereInput = p.status ? { status: p.status } : {};
  const [rows, total, revenue] = await Promise.all([
    prisma.payment.findMany({
      where, orderBy: { createdAt: "desc" }, skip: (p.page - 1) * p.pageSize, take: p.pageSize,
      select: { id: true, status: true, amountPaise: true, refundedPaise: true, method: true, razorpayPaymentId: true, failureReason: true, createdAt: true, purchase: { select: { receiptNo: true, user: { select: { email: true } }, series: { select: { title: true } }, plan: { select: { name: true } } } } },
    }),
    prisma.payment.count({ where }),
    prisma.payment.aggregate({ where: { status: { in: ["CAPTURED", "PARTIALLY_REFUNDED", "REFUNDED"] } }, _sum: { amountPaise: true, refundedPaise: true }, _count: true }),
  ]);
  return { ...page(rows.map((r) => ({ id: r.id, status: r.status, amountPaise: r.amountPaise, refundedPaise: r.refundedPaise, method: r.method, razorpayPaymentId: r.razorpayPaymentId, failureReason: r.failureReason, createdAt: r.createdAt, receiptNo: r.purchase.receiptNo, email: r.purchase.user.email, series: r.purchase.series?.title ?? (r.purchase.plan ? `${r.purchase.plan.name} (All-Access Pass)` : "Purchase") })), total, p),
    summary: { paidCount: revenue._count, grossPaise: revenue._sum.amountPaise ?? 0, refundedPaise: revenue._sum.refundedPaise ?? 0, netPaise: (revenue._sum.amountPaise ?? 0) - (revenue._sum.refundedPaise ?? 0) } };
}
