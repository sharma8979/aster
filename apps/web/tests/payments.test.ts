import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { formatINR, formatReceiptNo, signForTests, verifyCheckoutSignature, verifyWebhookSignature } from "../src/lib/razorpay-sig";

const SECRET = "key_secret_value";

describe("checkout signature", () => {
  const good = signForTests(SECRET, "order_1|pay_1");
  it("accepts the genuine signature", () => expect(verifyCheckoutSignature("order_1", "pay_1", good, SECRET)).toBe(true));
  it("rejects a different payment or order id", () => {
    expect(verifyCheckoutSignature("order_1", "pay_2", good, SECRET)).toBe(false);
    expect(verifyCheckoutSignature("order_2", "pay_1", good, SECRET)).toBe(false);
  });
  it("rejects wrong secret, empty, truncated, non-hex and wrong-length input without throwing", () => {
    expect(verifyCheckoutSignature("order_1", "pay_1", good, "other")).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", "", SECRET)).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", good.slice(0, 10), SECRET)).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", "z".repeat(64), SECRET)).toBe(false);
    expect(verifyCheckoutSignature("order_1", "pay_1", good, "")).toBe(false);
  });
  it("never throws on hostile signatures (would otherwise be a 500)", () => {
    for (const s of ["z".repeat(64), "00".repeat(40), "\u0000".repeat(64), "é".repeat(64), "g1".repeat(32)]) expect(verifyCheckoutSignature("order_1", "pay_1", s, SECRET)).toBe(false);
    for (const s of ["z".repeat(64), "", "0".repeat(65)]) expect(verifyWebhookSignature("{}", s, "wh")).toBe(false);
  });
  it("is case-insensitive on hex digits only", () => expect(verifyCheckoutSignature("order_1", "pay_1", good.toUpperCase(), SECRET)).toBe(true));
  it("does not confuse ids by concatenation (separator matters)", () => {
    const sig = signForTests(SECRET, "order_1|pay_1");
    expect(verifyCheckoutSignature("order_1|pay", "_1", sig, SECRET)).toBe(false);
    expect(verifyCheckoutSignature("order_", "1|pay_1", sig, SECRET)).toBe(false);
  });
});

describe("webhook signature", () => {
  const body = JSON.stringify({ event: "payment.captured", payload: {} });
  const sig = signForTests("wh", body);
  it("verifies the raw body", () => expect(verifyWebhookSignature(body, sig, "wh")).toBe(true));
  it("rejects any change to the body, even whitespace", () => {
    expect(verifyWebhookSignature(body + " ", sig, "wh")).toBe(false);
    expect(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 2), sig, "wh")).toBe(false);
  });
  it("rejects missing signature or secret", () => {
    expect(verifyWebhookSignature(body, null, "wh")).toBe(false);
    expect(verifyWebhookSignature(body, sig, "")).toBe(false);
  });
});

describe("formatting", () => {
  it("formats receipt numbers from a sequence", () => {
    expect(formatReceiptNo(2026, 42)).toBe("TM-2026-00000042");
    expect(formatReceiptNo(2027, BigInt(123456789))).toBe("TM-2027-123456789");
  });
  it("formats rupees from paise", () => {
    expect(formatINR(49900)).toBe("₹499");
    expect(formatINR(49950)).toBe("₹499.50");
    expect(formatINR(100000)).toBe("₹1,000");
  });
});
