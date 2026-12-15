import { route, parseBody } from "@/lib/api/http";
import { planUpdate } from "@/lib/validation/plan";
import { removePlan, updatePlan } from "@/server/services/passes";

export const PATCH = route("ADMIN", async ({ req, user, params }) => updatePlan(user, params.id, await parseBody(req, planUpdate)));
export const DELETE = route("ADMIN", ({ user, params }) => removePlan(user, params.id));
