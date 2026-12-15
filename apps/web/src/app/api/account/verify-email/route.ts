import { route } from "@/lib/api/http";
import { sendVerificationEmail } from "@/server/services/auth-tokens";

// Resend the verification link (signed-in user). Tight limit: it sends an email.
export const POST = route("STUDENT", async ({ user }) => sendVerificationEmail(user.id), { bucket: "verify-mail", limit: 3 });
