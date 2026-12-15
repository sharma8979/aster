import { route, parseBody } from "@/lib/api/http";
import { planCreate } from "@/lib/validation/plan";
import { createPlan, listPlansAdmin } from "@/server/services/passes";

export const GET = route("ADMIN", () => listPlansAdmin());
export const POST = route("ADMIN", async ({ req, user }) => createPlan(user, await parseBody(req, planCreate)));
