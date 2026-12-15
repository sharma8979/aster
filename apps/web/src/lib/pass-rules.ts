/** All-Access Pass rules. Pure functions so they can be unit-tested without a database. */

export const RENEWAL_WINDOW_DAYS = 14;
const DAY = 86_400_000;

export type PassWindow = { status: string; startsAt: Date; endsAt: Date | null };

/** A pass grants access while it is ACTIVE, has started, and has not ended (endsAt null = lifetime). */
export function isPassActive(p: PassWindow, now: Date): boolean {
  return p.status === "ACTIVE" && p.startsAt.getTime() <= now.getTime() && (p.endsAt === null || p.endsAt.getTime() > now.getTime());
}

/** Passes that are running now or already queued to start (the only ones that matter for renewal). */
function live(passes: PassWindow[], now: Date) {
  return passes.filter((p) => p.status === "ACTIVE" && (p.endsAt === null || p.endsAt.getTime() > now.getTime()));
}

/** Where a newly bought pass starts: when the current one ends, or now if there is none. Used when granting a paid order. */
export function passStart(passes: PassWindow[], now: Date): Date {
  const rows = live(passes, now);
  if (rows.some((p) => p.endsAt === null)) return now;
  const latest = Math.max(now.getTime(), ...rows.map((p) => p.endsAt!.getTime()));
  return new Date(latest);
}

export function passEnd(startsAt: Date, durationDays: number | null): Date | null {
  return durationDays ? new Date(startsAt.getTime() + durationDays * DAY) : null;
}

/** May this user start buying a pass now? Prevents paying twice for the same period. */
export function checkCanBuyPass(passes: PassWindow[], now: Date): { ok: true } | { ok: false; reason: string } {
  const rows = live(passes, now);
  if (rows.some((p) => p.endsAt === null)) return { ok: false, reason: "You already have a lifetime All-Access Pass" };
  if (rows.length === 0) return { ok: true };
  const end = Math.max(...rows.map((p) => p.endsAt!.getTime()));
  const daysLeft = Math.ceil((end - now.getTime()) / DAY);
  if (daysLeft > RENEWAL_WINDOW_DAYS) {
    return { ok: false, reason: `Your All-Access Pass is active until ${new Date(end).toISOString().slice(0, 10)}. You can renew in the last ${RENEWAL_WINDOW_DAYS} days.` };
  }
  return { ok: true };
}

/** Short label such as "30 days", "1 year", "Lifetime". */
export function durationLabel(days: number | null): string {
  if (days === null) return "Lifetime";
  if (days % 365 === 0) return days === 365 ? "1 year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "1 month" : `${days / 30} months`;
  return `${days} days`;
}

export type QueuedPass = { id: string; startsAt: Date; endsAt: Date | null };

/**
 * After a pass is revoked, close the gap it leaves: remaining passes are packed back-to-back, each keeping its
 * own length. A pass that was queued behind the revoked one now starts as soon as the previous one ends (or now).
 * Returns only the passes whose dates change.
 */
export function repackPasses(passes: QueuedPass[], now: Date): { id: string; startsAt: Date; endsAt: Date | null }[] {
  const sorted = [...passes].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const changes: { id: string; startsAt: Date; endsAt: Date | null }[] = [];
  let cursor: Date | null = null; // end of the previous pass; null = nothing before it
  for (const p of sorted) {
    const length = p.endsAt ? p.endsAt.getTime() - p.startsAt.getTime() : null;
    let startsAt = p.startsAt;
    if (p.startsAt.getTime() > now.getTime()) {
      // only passes that have not started yet may move earlier
      const earliest = cursor ? Math.max(cursor.getTime(), now.getTime()) : now.getTime();
      if (earliest < p.startsAt.getTime()) startsAt = new Date(earliest);
    }
    const endsAt = length === null ? null : new Date(startsAt.getTime() + length);
    if (startsAt.getTime() !== p.startsAt.getTime()) changes.push({ id: p.id, startsAt, endsAt });
    cursor = endsAt;
    if (cursor === null) break; // lifetime: nothing can follow
  }
  return changes;
}
