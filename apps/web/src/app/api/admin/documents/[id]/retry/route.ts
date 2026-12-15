import { route } from "@/lib/api/http";
import { retryDocument } from "@/server/services/documents";

export const POST = route("ADMIN", ({ user, params }) => retryDocument(user, params.id));
