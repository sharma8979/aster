import "server-only";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Object storage for uploaded source documents.
 *  - Production: any S3-compatible bucket (Cloudflare R2, AWS S3, MinIO) via S3_* env vars.
 *  - Development without a bucket: a private directory on local disk (STORAGE_DIR, never served over HTTP).
 * Objects are addressed by server-generated keys only; the client's file name is never part of a key.
 */
export interface Storage {
  readonly driver: "s3" | "local";
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

function s3(): Storage {
  const bucket = process.env.S3_BUCKET!;
  const client = new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT && !process.env.S3_ENDPOINT.includes("r2.cloudflarestorage.com"),
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
  });
  return {
    driver: "s3",
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async get(key) {
      const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!out.Body) throw new Error("Empty object body");
      return out.Body.transformToByteArray();
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

function local(): Storage {
  const root = path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR || ".storage");
  const file = (key: string) => {
    const p = path.resolve(/*turbopackIgnore: true*/ root, key);
    if (!p.startsWith(root + path.sep)) throw new Error("Invalid storage key"); // path-traversal guard
    return p;
  };
  return {
    driver: "local",
    async put(key, body) {
      const p = file(key);
      await mkdir(/*turbopackIgnore: true*/ path.dirname(p), { recursive: true });
      await writeFile(/*turbopackIgnore: true*/ p, body);
    },
    async get(key) {
      return new Uint8Array(await readFile(/*turbopackIgnore: true*/ file(key)));
    },
    async remove(key) {
      await rm(/*turbopackIgnore: true*/ file(key), { force: true });
    },
  };
}

let cached: Storage | undefined;
export function getStorage(): Storage {
  if (cached) return cached;
  const configured = process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY;
  if (!configured && process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_STORAGE !== "true") {
    throw new Error("Object storage (S3_*) must be configured in production (or set ALLOW_LOCAL_STORAGE=true for a single host with a persistent disk)");
  }
  return (cached = configured ? s3() : local());
}
