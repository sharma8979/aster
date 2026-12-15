import { route, parseBody } from "@/lib/api/http";
import { verifyBody } from "@/lib/validation/payment";
import { verifyPayment } from "@/server/services/payments";

export const POST = route("STUDENT", async ({ req, user }) => verifyPayment(user, await parseBody(req, verifyBody)), { bucket: "pay-verify", limit: 30 });
