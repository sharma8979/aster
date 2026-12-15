import "server-only";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z, ZodError, type ZodType } from "zod";
import { getApiUser } from "@/lib/auth/guards";
import type { AppRole } from "@/lib/auth/rbac";
import { rateLimit } from "@/lib/rate-limit";
import { isAllowedOrigin } from "@/lib/origin";

export class AppError extends Error {
  constructor(public status: number, message: string, public code = "error", public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = "Resource") => new AppError(404, `${what} not found`, "not_found");
export const conflict = (msg: string, details?: unknown) => new AppError(409, msg, "conflict", details);
export const badRequest = (msg: string, details?: unknown) => new AppError(400, msg, "bad_request", details);
export const forbidden = (msg = "Forbidden") => new AppError(403, msg, "forbidden");

type ApiUser = NonNullable<Awaited<ReturnType<typeof getApiUser>>>;
type Ctx = { params: Promise<Record<string, string>> };
type HandlerArgs = { req: Request; user: ApiUser; params: Record<string, string> };

/**
 * Wraps a route handler: authentication + minimum role, per-user rate limiting,
 * uniform error -> JSON mapping. Business logic stays in server/services.
 */
export function route(minRole: AppRole, fn: (a: HandlerArgs) => Promise<unknown>, opts: { limit?: number; bucket?: string } = {}) {
  return async (req: Request, ctx: Ctx) => {
    try {
      const user = await getApiUser(minRole);
      if (!user) return json({ error: "Unauthorized" }, 401);
      const mutating = req.method !== "GET";
      if (mutating && !isAllowedOrigin(req.headers.get("origin"), [req.headers.get("x-forwarded-host"), req.headers.get("host")], [process.env.AUTH_URL, process.env.APP_URL])) {
        return json({ error: "Cross-origin request blocked" }, 403);
      }
      // Each route family has its own bucket so heavy autosaving can never starve submit/start.
      const rl = await rateLimit(`api:${user.id}:${opts.bucket ?? (mutating ? "w" : "r")}`, opts.limit ?? (mutating ? 120 : 600), 60_000);
      if (!rl.ok) return json({ error: "Too many requests" }, 429, { "Retry-After": String(rl.retryAfterSec) });
      const params = ctx?.params ? await ctx.params : {};
      const result = await fn({ req, user, params });
      if (result instanceof Response) return result;
      return json(result ?? { ok: true }, req.method === "POST" ? 201 : 200);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Public (signed-out) endpoint: same-origin check, per-IP rate limit, uniform error mapping. */
export function publicRoute(fn: (req: Request) => Promise<unknown>, opts: { bucket: string; limit: number; windowMs?: number }) {
  return async (req: Request) => {
    try {
      if (!isAllowedOrigin(req.headers.get("origin"), [req.headers.get("x-forwarded-host"), req.headers.get("host")], [process.env.AUTH_URL, process.env.APP_URL])) {
        return json({ error: "Cross-origin request blocked" }, 403);
      }
      const rl = await rateLimit(`pub:${opts.bucket}:${clientIp(req) ?? "unknown"}`, opts.limit, opts.windowMs ?? 60_000);
      if (!rl.ok) return json({ error: "Too many requests. Try again later." }, 429, { "Retry-After": String(rl.retryAfterSec) });
      return json((await fn(req)) ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers });
}

function errorResponse(e: unknown) {
  if (e instanceof AppError) return json({ error: e.message, code: e.code, details: e.details }, e.status);
  if (e instanceof ZodError) return json({ error: "Validation failed", code: "validation", details: e.flatten() }, 400);
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") return json({ error: "Already exists", code: "conflict", details: e.meta }, 409);
    if (e.code === "P2025") return json({ error: "Not found", code: "not_found" }, 404);
    if (e.code === "P2003" || e.code === "P2014") return json({ error: "Referenced by other records", code: "conflict" }, 409);
  }
  console.error("[api] unhandled", e);
  return json({ error: "Internal server error" }, 500);
}

const MAX_JSON_BYTES = 1_000_000;

export async function parseBody<T>(req: Request, schema: ZodType<T, unknown>): Promise<T> {
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new AppError(413, "Request body too large", "too_large");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw badRequest("Body must be valid JSON"); }
  return schema.parse(raw);
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
});

export function parseQuery<T>(req: Request, schema: ZodType<T, unknown>): T {
  return schema.parse(Object.fromEntries(new URL(req.url).searchParams));
}

export function page<T>(items: T[], total: number, p: { page: number; pageSize: number }) {
  return { items, page: p.page, pageSize: p.pageSize, total, totalPages: Math.max(1, Math.ceil(total / p.pageSize)) };
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}


