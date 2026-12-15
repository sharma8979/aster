import { route, parseBody } from "@/lib/api/http";
import { seriesUpdate } from "@/lib/validation/catalogue";
import { getSeriesAdmin, removeSeries, updateSeries } from "@/server/services/catalogue-admin";

export const GET = route("ADMIN", ({ params }) => getSeriesAdmin(params.id));
export const PATCH = route("ADMIN", async ({ req, user, params }) => updateSeries(user, params.id, await parseBody(req, seriesUpdate)));
export const DELETE = route("ADMIN", ({ user, params }) => removeSeries(user, params.id));
