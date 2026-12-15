import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { registerSchema } from "@/lib/validation/auth";
import { hashPassword } from "@/lib/auth/password";
import { mailDeliverable } from "@/lib/mailer";
import { sendVerificationEmail } from "@/server/services/auth-tokens";
import { rateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!(await rateLimit(`register:${ip}`, 5, 60 * 60_000)).ok) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", fields: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  const { name, email, password } = parsed.data;
  try {
    // Role is NEVER taken from the request – public signup is always STUDENT.
    // New accounts must confirm an emailed 6-digit code at their first sign-in. Only when email can be delivered,
    // otherwise nobody could ever finish signing up.
    const otp = mailDeliverable();
    const created = await prisma.user.create({
      data: { name, email, passwordHash: await hashPassword(password), role: "STUDENT", signupOtpPending: otp },
      select: { id: true },
    });
    if (!otp) await sendVerificationEmail(created.id).catch((e) => console.error("[register] verification mail failed", e));
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
    }
    throw e;
  }
  return NextResponse.json({ ok: true, otpRequired: mailDeliverable() }, { status: 201 });
}

