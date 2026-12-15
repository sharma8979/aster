import { route, parseBody } from "@/lib/api/http";
import { refundBody } from "@/lib/validation/payment";
import { adminRefund } from "@/server/services/payments";

// Moving money back is a finance action: super admins only.
export const POST = route("SUPER_ADMIN", async ({ req, user, params }) => adminRefund(user, params.id, await parseBody(req, refundBody)), { bucket: "pay-refund", limit: 20 });
