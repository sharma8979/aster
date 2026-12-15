import { route, parseQuery } from "@/lib/api/http";
import { paymentListQuery } from "@/lib/validation/payment";
import { listPayments } from "@/server/services/payments";

export const GET = route("ADMIN", ({ req }) => listPayments(parseQuery(req, paymentListQuery)));
