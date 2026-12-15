import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig } from "@/auth.config";
import { prisma } from "@/lib/db/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { loginSchema } from "@/lib/validation/auth";
import { checkSecondStep } from "@/server/services/two-factor";
import { rateLimit } from "@/lib/rate-limit";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    // Runs on Node (not in the edge proxy): ends sessions after a password change, suspension or deletion.
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.role = user.role;
        token.sv = user.sessionVersion ?? 0;
        return token;
      }
      const row = await prisma.user.findUnique({ where: { id: token.id }, select: { status: true, sessionVersion: true, role: true } });
      if (!row || row.status !== "ACTIVE" || row.sessionVersion !== (token.sv ?? 0)) return null;
      token.role = row.role; // role changes by a super admin apply without a new login
      return token;
    },
  },
  providers: [
    Credentials({
      async authorize(raw) {
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password, code } = parsed.data;

        // Brute-force guard: 10 attempts / 15 min / email
        if (!(await rateLimit(`login:${email}`, 10, 15 * 60_000)).ok) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user?.passwordHash || user.status !== "ACTIVE") return null;
        if (!(await verifyPassword(password, user.passwordHash))) return null;
        // second step (authenticator, emailed sign-up code or emailed sign-in code): the password alone never signs in such accounts
        if (!(await checkSecondStep(user, code ?? ""))) return null;

        return { id: user.id, email: user.email, name: user.name, role: user.role, sessionVersion: user.sessionVersion };
      },
    }),
  ],
});

