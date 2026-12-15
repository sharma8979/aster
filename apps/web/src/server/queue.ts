import "server-only";
import { Queue } from "bullmq";
import Redis from "ioredis";

export const DOC_QUEUE = "document-processing";
export const MAX_ATTEMPTS = 3;

/** BullMQ needs its own connection with blocking-friendly options (not the shared rate-limit client). */
export function bullConnection() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL is required for background jobs");
  return new Redis(url, { maxRetriesPerRequest: null });
}

const g = globalThis as unknown as { docQueue?: Queue };

function getQueue(): Queue {
  if (!g.docQueue) g.docQueue = new Queue(DOC_QUEUE, { connection: bullConnection() });
  return g.docQueue;
}

/** Enqueue extraction for a DocumentProcessingJob. `run` makes the BullMQ job id unique per (re)try. */
export async function enqueueDocumentJob(jobId: string, run: number) {
  await getQueue().add("extract", { jobId }, {
    jobId: `${jobId}-r${run}`,
      attempts: MAX_ATTEMPTS,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: 200,
      removeOnFail: 500,
  });
}
