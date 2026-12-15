import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { base32Decode, base32Encode, decryptSecret, encryptSecret, hashRecovery, hotp, looksLikeRecovery, newRecoveryCodes, newSecret, otpauthUri, stepAt, verifyTotp } from "../src/lib/totp";

process.env.AUTH_SECRET ??= "test-secret-0123456789-0123456789-abcdef";
// RFC 4226 appendix D test vectors (secret "12345678901234567890")
const RFC = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it("matches the RFC 4226 HOTP test vectors", () => {
    const want = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    want.forEach((code, i) => expect(hotp(RFC, i)).toBe(code));
  });
  it("matches the RFC 6238 SHA-1 vector at t=59s (last 6 digits of 94287082)", () => expect(hotp(RFC, stepAt(59_000))).toBe("287082"));
  it("base32 round-trips", () => {
    const s = newSecret();
    expect(s.length).toBe(32);
    expect(base32Encode(base32Decode(s))).toBe(s);
  });
  it("accepts the current code and one step of clock drift, not two", () => {
    const now = 1_700_000_000_000, step = stepAt(now);
    expect(verifyTotp(RFC, hotp(RFC, step), now)).toBe(step);
    expect(verifyTotp(RFC, hotp(RFC, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC, hotp(RFC, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(RFC, hotp(RFC, step - 2), now)).toBe(null);
  });
  it("rejects replay of an already used step", () => {
    const now = 1_700_000_000_000, step = stepAt(now);
    expect(verifyTotp(RFC, hotp(RFC, step), now, step)).toBe(null);
    expect(verifyTotp(RFC, hotp(RFC, step), now, step - 1)).toBe(step);
  });
  it("rejects malformed codes", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "12 34 5x"]) expect(verifyTotp(RFC, bad)).toBe(null);
  });
  it("ignores spaces in the code", () => {
    const now = 1_700_000_000_000, c = hotp(RFC, stepAt(now));
    expect(verifyTotp(RFC, `${c.slice(0, 3)} ${c.slice(3)}`, now)).toBe(stepAt(now));
  });
  it("builds an otpauth URI", () => {
    const u = otpauthUri("ABC234", "a@b.com");
    expect(u.startsWith("otpauth://totp/TestMaster%3Aa%40b.com?secret=ABC234")).toBe(true);
  });
});

describe("secret storage and recovery codes", () => {
  it("encrypts and decrypts, with a fresh IV each time", () => {
    const s = newSecret(), a = encryptSecret(s), b = encryptSecret(s);
    expect(a === b).toBe(false);
    expect(a.includes(s)).toBe(false);
    expect(decryptSecret(a)).toBe(s);
  });
  it("refuses a tampered ciphertext", () => {
    const parts = encryptSecret("SECRET").split(".");
    parts[2] = Buffer.from("tampered").toString("base64");
    let threw = false;
    try { decryptSecret(parts.join(".")); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it("generates unique, well-formed recovery codes and hashes them case-insensitively", () => {
    const codes = newRecoveryCodes();
    expect(codes.length).toBe(10);
    expect(new Set(codes).size).toBe(10);
    expect(codes.every(looksLikeRecovery)).toBe(true);
    expect(hashRecovery(codes[0].toUpperCase())).toBe(hashRecovery(` ${codes[0]} `));
    expect(looksLikeRecovery("123456")).toBe(false);
  });
});
