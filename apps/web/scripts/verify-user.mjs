// Dev/test helper: mark an account as email-verified so it can sign in without the emailed sign-up code.
//   node scripts/verify-user.mjs someone@example.com
import { PrismaClient } from "@prisma/client";
try { process.loadEnvFile(new URL("../.env", import.meta.url)); } catch { /* env provided */ }
const prisma = new PrismaClient();
const email = process.argv[2];
if (!email) { console.error("usage: node scripts/verify-user.mjs <email>"); process.exit(2); }
const r = await prisma.user.updateMany({ where: { email: email.toLowerCase() }, data: { signupOtpPending: false, emailVerified: new Date() } });
console.log(r.count ? `verified ${email}` : `no such user: ${email}`);
await prisma.$disconnect();
