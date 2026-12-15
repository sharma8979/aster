import type { NextAuthConfig } from "next-auth";
import { homeFor, requiredRoleForPath, hasMinRole } from "@/lib/auth/rbac";

/** Edge-safe config (no DB / bcrypt imports) – shared by proxy.ts and auth.ts. */
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 7 },
  providers: [],
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const role = auth?.user?.role;
      const required = requiredRoleForPath(nextUrl.pathname);
      if (required) return hasMinRole(role, required); // false -> redirect to /login
      // Signed-in users shouldn't see login/register again
      if (auth?.user && ["/login", "/register"].includes(nextUrl.pathname)) {
        return Response.redirect(new URL(homeFor(role), nextUrl));
      }
      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.role = user.role;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id;
      session.user.role = token.role;
      return session;
    },
  },
} satisfies NextAuthConfig;
