import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sweepExpiredAttempts } from "@/server/services/attempts";

export const dynamic = "force-dynamic";

/** Called by the scheduler (Railway cron / BullMQ repeatable job). Protected by a shared secret. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Sweeper not configured" }, { status: 503 });
  const given = Buffer.from(req.headers.get("x-cron-secret") ?? "");
  const want = Buffer.from(secret);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await sweepExpiredAttempts());
}
