import { route } from "@/lib/api/http";
import { publishTest, unpublishTest } from "@/server/services/tests";

export const POST = route("ADMIN", async ({ user, params }) => ({ ...(await publishTest(user, params.id)) }));
export const DELETE = route("ADMIN", async ({ user, params }) => ({ ...(await unpublishTest(user, params.id)) }));
