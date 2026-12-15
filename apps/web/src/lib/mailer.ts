import "server-only";
import { sendSmtp } from "@/lib/smtp";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

export type Mail = { to: string; subject: string; text: string };

export const mailConfigured = () => !!process.env.SMTP_HOST;

/** Can a code actually reach a person? False in production without SMTP: features that depend on email must then stay off. */
export const mailDeliverable = () => mailConfigured() || process.env.NODE_ENV !== "production" || process.env.MAIL_OUTBOX === "file";

/**
 * Sends through SMTP when SMTP_HOST is set. Without it (local dev) the message is written to
 * <STORAGE_DIR>/outbox.jsonl and the console instead, so password-reset links can be followed by hand.
 * In production an unconfigured mailer only logs a warning (the message is NOT delivered) unless MAIL_OUTBOX=file (used by CI).
 */
export async function sendMail(mail: Mail): Promise<void> {
  if (mailConfigured()) {
    await sendSmtp(
      { host: process.env.SMTP_HOST!, port: Number(process.env.SMTP_PORT ?? 587), user: process.env.SMTP_USER || undefined, password: process.env.SMTP_PASSWORD, from: process.env.MAIL_FROM ?? process.env.SMTP_USER ?? "no-reply@localhost" },
      mail,
    );
    return;
  }
  if (process.env.NODE_ENV === "production" && process.env.MAIL_OUTBOX !== "file") {
    console.warn(`[mail] SMTP_HOST is not set - email "${mail.subject}" was NOT delivered`);
    return;
  }
  console.log(`[mail:dev] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
  const dir = path.resolve(process.env.STORAGE_DIR ?? ".storage");
  await mkdir(dir, { recursive: true });
  await appendFile(path.join(dir, "outbox.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...mail }) + "\n");
}
