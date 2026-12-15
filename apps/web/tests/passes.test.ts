import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { RENEWAL_WINDOW_DAYS, checkCanBuyPass, durationLabel, isPassActive, passEnd, passStart, repackPasses } from "../src/lib/pass-rules";
import { canStartTest } from "../src/lib/access";
import { planCreate } from "../src/lib/validation/plan";

const DAY = 86_400_000;
const now = new Date("2027-01-10T00:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * DAY);
const sub = (startDays: number, endDays: number | null, status = "ACTIVE") => ({ status, startsAt: at(startDays), endsAt: endDays === null ? null : at(endDays) });

describe("pass activity window", () => {
  it("is active between start and end", () => expect(isPassActive(sub(-5, 5), now)).toBe(true));
  it("is not active before it starts or after it ends", () => {
    expect(isPassActive(sub(3, 30), now)).toBe(false);
    expect(isPassActive(sub(-30, -1), now)).toBe(false);
  });
  it("lifetime (no end date) stays active", () => expect(isPassActive(sub(-400, null), now)).toBe(true));
  it("revoked passes never count", () => expect(isPassActive(sub(-5, 5, "REVOKED"), now)).toBe(false));
  it("a pass ending exactly now is over", () => expect(isPassActive(sub(-5, 0), now)).toBe(false));
});

describe("buying and renewing", () => {
  it("a new buyer may buy", () => expect(checkCanBuyPass([], now).ok).toBe(true));
  it("cannot buy while a long pass is running", () => {
    const r = checkCanBuyPass([sub(-10, 200)], now);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason.includes(`last ${RENEWAL_WINDOW_DAYS} days`)).toBe(true);
  });
  it("may renew inside the renewal window", () => expect(checkCanBuyPass([sub(-350, 10)], now).ok).toBe(true));
  it("exactly at the window edge is allowed, one day more is not", () => {
    expect(checkCanBuyPass([sub(-100, RENEWAL_WINDOW_DAYS)], now).ok).toBe(true);
    expect(checkCanBuyPass([sub(-100, RENEWAL_WINDOW_DAYS + 1)], now).ok).toBe(false);
  });
  it("lifetime holders can never buy again", () => expect(checkCanBuyPass([sub(-1, null)], now).ok).toBe(false));
  it("expired or revoked passes do not block a purchase", () => expect(checkCanBuyPass([sub(-100, -1), sub(-5, 100, "REVOKED")], now).ok).toBe(true));
  it("an already-queued renewal blocks buying a third pass", () => expect(checkCanBuyPass([sub(-350, 10), sub(10, 375)], now).ok).toBe(false));
});

describe("where a new pass starts", () => {
  it("now when nothing is running", () => expect(passStart([], now).getTime()).toBe(now.getTime()));
  it("when the current pass ends (no overlap, no lost days)", () => expect(passStart([sub(-350, 10)], now).getTime()).toBe(at(10).getTime()));
  it("after the latest queued pass", () => expect(passStart([sub(-350, 10), sub(10, 375)], now).getTime()).toBe(at(375).getTime()));
  it("ignores passes that already ended", () => expect(passStart([sub(-100, -2)], now).getTime()).toBe(now.getTime()));
  it("end date adds the plan duration; null means lifetime", () => {
    expect(passEnd(now, 365)?.getTime()).toBe(at(365).getTime());
    expect(passEnd(now, null)).toBe(null);
  });
});

describe("access decision", () => {
  const base = { seriesIsFree: false, testIsFreePreview: false, hasEntitlement: false, isStaff: false };
  it("locked without entitlement or pass", () => expect(canStartTest(base)).toBe(false));
  it("a pass unlocks a paid series", () => expect(canStartTest({ ...base, hasPass: true })).toBe(true));
  it("an entitlement still works without a pass", () => expect(canStartTest({ ...base, hasEntitlement: true })).toBe(true));
});

describe("labels and plan validation", () => {
  it("formats durations", () => {
    expect(durationLabel(30)).toBe("1 month");
    expect(durationLabel(90)).toBe("3 months");
    expect(durationLabel(365)).toBe("1 year");
    expect(durationLabel(730)).toBe("2 years");
    expect(durationLabel(45)).toBe("45 days");
    expect(durationLabel(null)).toBe("Lifetime");
  });
  it("accepts a sensible plan and defaults to lifetime-less draft", () => {
    const p = planCreate.parse({ name: "Yearly", pricePaise: 99900, durationDays: 365 });
    expect(p.status).toBe("DRAFT");
    expect(p.features.length).toBe(0);
  });
  it("rejects prices below ₹1, absurd durations and unnamed plans", () => {
    expect(planCreate.safeParse({ name: "X1", pricePaise: 50 }).success).toBe(false);
    expect(planCreate.safeParse({ name: "Yearly", pricePaise: 9900, durationDays: 99999 }).success).toBe(false);
    expect(planCreate.safeParse({ name: "", pricePaise: 9900 }).success).toBe(false);
  });
  it("null duration means lifetime", () => expect(planCreate.parse({ name: "Forever", pricePaise: 499900, durationDays: null }).durationDays).toBe(null));
});

describe("closing the gap after a refund", () => {
  const q = (id: string, s: number, e: number | null) => ({ id, startsAt: at(s), endsAt: e === null ? null : at(e) });
  it("moves a queued renewal forward to now when the running pass is revoked", () => {
    // pass A (revoked) ran -10..20, B queued 20..50 -> B should now run 0..30
    const c = repackPasses([q("b", 20, 50)], now);
    expect(c.length).toBe(1);
    expect(c[0].startsAt.getTime()).toBe(now.getTime());
    expect(c[0].endsAt!.getTime()).toBe(at(30).getTime());
  });
  it("leaves a pass that is already running untouched", () => expect(repackPasses([q("a", -5, 25)], now).length).toBe(0));
  it("chains several queued passes back to back", () => {
    const c = repackPasses([q("b", 20, 50), q("c", 50, 80)], now);
    expect(c.find((x) => x.id === "c")!.startsAt.getTime()).toBe(at(30).getTime());
  });
  it("does nothing when there is no gap", () => expect(repackPasses([q("a", -5, 5), q("b", 5, 35)], now).length).toBe(0));
});
