import { describe, it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect } from "./helpers/expect";
import { isAllowedOrigin } from "../src/lib/origin";

describe("isAllowedOrigin (CSRF defence)", () => {
  const hosts = ["app.example.com"];
  it("allows requests with no Origin header (non-browser clients)", () => expect(isAllowedOrigin(null, hosts)).toBe(true));
  it("allows the same host over http or https", () => {
    expect(isAllowedOrigin("https://app.example.com", hosts)).toBe(true);
    expect(isAllowedOrigin("http://app.example.com", hosts)).toBe(true);
  });
  it("blocks other hosts, sub-domains, look-alikes and ports", () => {
    expect(isAllowedOrigin("https://evil.example", hosts)).toBe(false);
    expect(isAllowedOrigin("https://app.example.com.evil.example", hosts)).toBe(false);
    expect(isAllowedOrigin("https://x.app.example.com", hosts)).toBe(false);
    expect(isAllowedOrigin("https://app.example.com:8443", hosts)).toBe(false);
  });
  it("blocks malformed and non-http origins, including the literal 'null'", () => {
    expect(isAllowedOrigin("null", hosts)).toBe(false);
    expect(isAllowedOrigin("not a url", hosts)).toBe(false);
    expect(isAllowedOrigin("file:///etc/passwd", hosts)).toBe(false);
    expect(isAllowedOrigin("javascript:alert(1)", hosts)).toBe(false);
  });
  it("honours the proxy's forwarded host list and configured app URLs", () => {
    expect(isAllowedOrigin("https://public.example", ["public.example, internal:3000", "internal:3000"])).toBe(true);
    expect(isAllowedOrigin("https://www.mysite.com", [], ["https://www.mysite.com/"])).toBe(true);
    expect(isAllowedOrigin("https://www.mysite.com", [], ["garbage"])).toBe(false);
  });
});

describe("local object storage", () => {
  it("round-trips bytes and refuses path traversal", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "tm-store-"));
    process.env.STORAGE_DIR = dir;
    delete process.env.S3_BUCKET;
    try {
      const { getStorage } = await import("../src/lib/storage");
      const s = getStorage();
      expect(s.driver).toBe("local");
      await s.put("documents/2026/a.csv", new Uint8Array([1, 2, 3]), "text/csv");
      expect(Array.from(await s.get("documents/2026/a.csv"))).toEqual([1, 2, 3]);
      let blocked = 0;
      for (const bad of ["../escape.txt", "documents/../../escape.txt", "/etc/passwd", "..\\..\\x"]) {
        try { await s.put(bad, new Uint8Array([0]), "x"); } catch { blocked++; }
      }
      expect(blocked).toBe(4);
      await s.remove("documents/2026/a.csv");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
