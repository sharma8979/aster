type Env = Record<string, string | undefined>;

const WEAK = /^(changeme|secret|password|test|dev|example|placeholder)/i;

/** Pure validation of production configuration. Returns human-readable problems (empty = OK). */
export function checkProductionEnv(env: Env): string[] {
  const out: string[] = [];
  const need = (k: string) => { if (!env[k]?.trim()) out.push(`${k} is required`); };
  need("DATABASE_URL"); need("REDIS_URL");

  const secret = env.AUTH_SECRET ?? "";
  if (!secret) out.push("AUTH_SECRET is required (generate with: npx auth secret)");
  else if (secret.length < 32 || WEAK.test(secret)) out.push("AUTH_SECRET is too short or looks like a placeholder (need 32+ random characters)");

  if (!env.AUTH_URL && !env.AUTH_TRUST_HOST) out.push("Set AUTH_URL to the public https URL (or AUTH_TRUST_HOST=true behind a trusted proxy)");
  if (env.AUTH_URL && !/^https:\/\//.test(env.AUTH_URL)) out.push("AUTH_URL must be https:// in production");

  const keyId = env.RAZORPAY_KEY_ID, keySecret = env.RAZORPAY_KEY_SECRET;
  if (!!keyId !== !!keySecret) out.push("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set together");
  if (keyId && !env.RAZORPAY_WEBHOOK_SECRET) out.push("RAZORPAY_WEBHOOK_SECRET is required when payments are enabled (webhooks are the safety net)");
  if (env.RAZORPAY_API_BASE) out.push("RAZORPAY_API_BASE must not be set in production (test seam only)");

  const s3 = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].filter((k) => env[k]);
  if (s3.length === 0 && env.ALLOW_LOCAL_STORAGE === "true") { /* explicit single-host opt-in: uploads go to STORAGE_DIR, which must be a persistent volume */ }
  else if (s3.length === 0) out.push("Object storage is not configured (S3_BUCKET / S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY) - uploads would fail");
  else if (s3.length < 3) out.push("S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must all be set");

  if (env.EXTRACTOR_URL && !env.EXTRACTOR_SHARED_SECRET) out.push("EXTRACTOR_SHARED_SECRET is required when EXTRACTOR_URL is set");
  if (!env.CRON_SECRET) out.push("CRON_SECRET is required (protects the expired-attempt sweeper endpoint)");
  return out;
}