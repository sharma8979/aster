import { route } from "@/lib/api/http";
import { createPassCheckout } from "@/server/services/payments";

export const POST = route("STUDENT", ({ user, params }) => createPassCheckout(user, params.id), { bucket: "pay-checkout", limit: 10 });
