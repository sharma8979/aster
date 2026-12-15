/**
 * Background worker: node --conditions=react-server --import tsx src/worker.ts   (npm run worker)
 * Runs separately from the web server so heavy extraction never blocks requests.
 */
import "./worker-env"; // must stay first: loads .env before other modules read process.env
import { Worker } from "bullmq";
import { DOC_QUEUE, MAX_ATTEMPTS, bullConnection } from "@/server/queue";
import { processDocumentJob } from "@/server/services/document-processor";

const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);

const worker = new Worker<{ jobId: string }>(
  DOC_QUEUE,
  async (job) => processDocumentJob(job.data.jobId, { attemptNo: job.attemptsMade + 1, maxAttempts: job.opts.attempts ?? MAX_ATTEMPTS }),
  { connection: bullConnection(), concurrency },
);

worker.on("ready", () => console.log(`[worker] listening on "${DOC_QUEUE}" (concurrency ${concurrency})`));
worker.on("failed", (job, err) => console.warn(`[worker] job ${job?.id} attempt failed: ${err.message}`));
worker.on("error", (err) => console.error("[worker] error", err.message));

async function shutdown() {
  console.log("[worker] shutting down…");
  await worker.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
