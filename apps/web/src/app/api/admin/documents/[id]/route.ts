import { route } from "@/lib/api/http";
import { deleteDocument, getDocument } from "@/server/services/documents";

export const GET = route("ADMIN", ({ params }) => getDocument(params.id));
export const DELETE = route("ADMIN", ({ user, params }) => deleteDocument(user, params.id));
