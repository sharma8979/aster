import { route } from "@/lib/api/http";
import { repairImportedQuestions } from "@/server/services/document-repair";

// Re-read the file with the current extractor and clean up the questions imported from it.
export const POST = route("ADMIN", ({ user, params }) => repairImportedQuestions(user, params.id), { bucket: "doc-repair", limit: 10 });
