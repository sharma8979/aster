import { createHmac, timingSafeEqual } from "node:crypto";

const hex = (secret: string, data: string | Uint8Array) => createHmac("sha256", secret).update(data).digest("hex");

function safeEqualHex(a: string, b: string): boolean {
  // `b` is attacker-controlled: it must be well-formed hex of the same length, or Buffer.from/timingSafeEqual would throw.
  if (!a || !b || a.length !== b.length || !/^[0-9a-f]+$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a.toLowerCase(), "hex"), Buffer.from(b.toLowerCase(), "hex"));
}

/** Checkout success signature: HMAC-SHA256(key_secret, `${order_id}|${payment_id}`). */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  if (!orderId || !paymentId || !keySecret) return false;
  return safeEqualHex(hex(keySecret, `${orderId}|${paymentId}`), signature);
}

/** Webhook signature: HMAC-SHA256(webhook_secret, raw request body). Must be given the RAW bytes, not re-serialised JSON. */
export function verifyWebhookSignature(rawBody: string | Uint8Array, signature: string | null, webhookSecret: string): boolean {
  if (!signature || !webhookSecret) return false;
  return safeEqualHex(hex(webhookSecret, rawBody), signature);
}

export const signForTests = hex;

/** Format a receipt number from a DB sequence value: TM-2026-00000042. */
export const formatReceiptNo = (year: number, seq: number | bigint) => `TM-${year}-${String(seq).padStart(8, "0")}`;

export const formatINR = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
