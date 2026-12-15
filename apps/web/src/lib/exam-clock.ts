/**
 * Server-authoritative exam clock. Pure functions: the DB stores `expiresAt`; these decide
 * what a given instant means. The browser only ever *displays* what the server says.
 */
/** Responses that arrive slightly after expiry (network latency) are still accepted. */
export const SAVE_GRACE_MS = 5_000;

export const deadlineFor = (startedAt: Date, durationMinutes: number) => new Date(startedAt.getTime() + durationMinutes * 60_000);
export const remainingMs = (expiresAt: Date, now: Date) => Math.max(0, expiresAt.getTime() - now.getTime());
export const isExpired = (expiresAt: Date, now: Date) => now.getTime() >= expiresAt.getTime();
export const canAcceptSave = (expiresAt: Date, now: Date) => now.getTime() <= expiresAt.getTime() + SAVE_GRACE_MS;
/** A late submit is scored as if submitted at the deadline. */
export const effectiveSubmitTime = (expiresAt: Date, now: Date) => (now.getTime() > expiresAt.getTime() ? expiresAt : now);
