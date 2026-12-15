import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

const { auth } = NextAuth(authConfig);

// Optimistic gate only – every server action / route handler must re-check via lib/auth/guards.
export default auth;

export const config = {
  matcher: ["/dashboard/:path*", "/admin/:path*", "/attempt/:path*", "/tests/:path*", "/receipts/:path*", "/login", "/register"],
};

