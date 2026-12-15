import { route, parseQuery } from "@/lib/api/http";
import { paymentListQuery } from "@/lib/validation/payment";
import { listPayments } from "@/server/services/payments";

export const GET = route("SUPER_ADMIN", ({ req }) => listPayments(parseQuery(req, paymentListQuery)));
