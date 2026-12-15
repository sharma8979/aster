import { route } from "@/lib/api/http";
import { createCheckout } from "@/server/services/payments";

export const POST = route("STUDENT", ({ user, params }) => createCheckout(user, params.id), { bucket: "pay-checkout", limit: 10 });
