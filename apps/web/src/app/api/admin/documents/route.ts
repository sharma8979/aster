import { route, parseQuery, badRequest } from "@/lib/api/http";
import { documentListQuery } from "@/lib/validation/document";
import { MAX_UPLOAD_BYTES } from "@/lib/extraction";
import { listDocuments, uploadDocument } from "@/server/services/documents";

export const GET = route("ADMIN", ({ req }) => listDocuments(parseQuery(req, documentListQuery)));

export const POST = route("ADMIN", async ({ req, user }) => {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 1024 * 1024) throw badRequest("File is too large");
  const form = await req.formData().catch(() => { throw badRequest("Send the file as multipart/form-data"); });
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("Missing 'file' field");
  return uploadDocument(user, file);
}, { bucket: "doc-upload", limit: 30 });
