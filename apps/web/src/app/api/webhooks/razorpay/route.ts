import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/razorpay-sig";
import { handleWebhook } from "@/server/services/payments";

export const runtime = "nodejs";
const MAX_BODY = 512 * 1024;

/**
 * Razorpay webhook. Authenticated by HMAC over the RAW body (no session). Idempotent by x-razorpay-event-id.
 * 2xx = accepted (including duplicates/ignored events); 5xx makes Razorpay retry.
 */
export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  const eventId = req.headers.get("x-razorpay-event-id");
  if (!eventId || eventId.length > 100) return NextResponse.json({ error: "Missing event id" }, { status: 400 });
  try {
    const result = await handleWebhook(eventId, raw);
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    console.error("[webhook] processing failed", e);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
