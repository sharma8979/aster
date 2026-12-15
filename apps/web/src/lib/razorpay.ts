import "server-only";
import { AppError } from "@/lib/api/http";

/** Thin Razorpay REST client (Orders + Refunds only). Base URL is configurable so staging/proxies and local test doubles work. */
const base = () => (process.env.RAZORPAY_API_BASE || "https://api.razorpay.com").replace(/\/$/, "");

export function paymentsConfigured() {
  return !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function requireConfigured() {
  if (!paymentsConfigured()) throw new AppError(503, "Payments are not configured yet. Please try again later.", "payments_unconfigured");
  return { keyId: process.env.RAZORPAY_KEY_ID!, keySecret: process.env.RAZORPAY_KEY_SECRET! };
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const { keyId, keySecret } = requireConfigured();
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
        ...(idempotencyKey && { "X-Refund-Idempotency": idempotencyKey }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    console.error("[razorpay] network error", e);
    throw new AppError(502, "Could not reach the payment provider. Please try again.", "gateway_unreachable");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { description?: string } } & T;
  if (!res.ok) {
    console.error("[razorpay] error", res.status, data?.error?.description);
    throw new AppError(res.status >= 500 ? 502 : 400, data?.error?.description ?? "The payment provider rejected the request", "gateway_error");
  }
  return data as T;
}

export type RzpOrder = { id: string; amount: number; currency: string; status: string };
export type RzpRefund = { id: string; payment_id: string; amount: number; status: string };

export const createOrder = (p: { amountPaise: number; receipt: string; notes: Record<string, string> }) =>
  call<RzpOrder>("POST", "/v1/orders", { amount: p.amountPaise, currency: "INR", receipt: p.receipt, notes: p.notes });

export const createRefund = (paymentId: string, amountPaise: number, notes: Record<string, string>, idempotencyKey: string) =>
  call<RzpRefund>("POST", `/v1/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, notes }, idempotencyKey);
