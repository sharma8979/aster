import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { checkProductionEnv } from "../src/lib/env-check";

const good = {
  DATABASE_URL: "postgresql://u:p@h/db", REDIS_URL: "redis://h:6379", AUTH_SECRET: "x".repeat(10) + "Qw3rty-9fK2mZp8vL5nB7cD1eR4tY6uI", AUTH_URL: "https://app.example.com",
  S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s", EXTRACTOR_URL: "http://extractor:8000", EXTRACTOR_SHARED_SECRET: "shared", CRON_SECRET: "cron",
};

describe("checkProductionEnv", () => {
  it("accepts a complete configuration", () => expect(checkProductionEnv(good)).toEqual([]));
  it("accepts payments fully configured", () => expect(checkProductionEnv({ ...good, RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" })).toEqual([]));
  it("reports every missing basic variable", () => {
    const p = checkProductionEnv({});
    expect(p.some((x) => x.includes("DATABASE_URL"))).toBe(true);
    expect(p.some((x) => x.includes("REDIS_URL"))).toBe(true);
    expect(p.some((x) => x.includes("AUTH_SECRET"))).toBe(true);
    expect(p.some((x) => x.includes("CRON_SECRET"))).toBe(true);
  });
  it("rejects short or placeholder auth secrets and non-https URLs", () => {
    expect(checkProductionEnv({ ...good, AUTH_SECRET: "short" }).length).toBe(1);
    expect(checkProductionEnv({ ...good, AUTH_SECRET: "changeme" + "x".repeat(40) }).length).toBe(1);
    expect(checkProductionEnv({ ...good, AUTH_URL: "http://app.example.com" }).length).toBe(1);
  });
  it("requires the Razorpay trio together and forbids the test API base", () => {
    expect(checkProductionEnv({ ...good, RAZORPAY_KEY_ID: "k" }).length).toBeGreaterThan(0);
    expect(checkProductionEnv({ ...good, RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s" }).some((x) => x.includes("WEBHOOK"))).toBe(true);
    expect(checkProductionEnv({ ...good, RAZORPAY_API_BASE: "http://localhost:4010" }).some((x) => x.includes("RAZORPAY_API_BASE"))).toBe(true);
  });
  it("allows local disk storage only as an explicit opt-in", () => {
    const noS3 = { ...good, S3_BUCKET: undefined, S3_ACCESS_KEY_ID: undefined, S3_SECRET_ACCESS_KEY: undefined };
    expect(checkProductionEnv({ ...noS3, ALLOW_LOCAL_STORAGE: "true" })).toEqual([]);
    expect(checkProductionEnv({ ...noS3, ALLOW_LOCAL_STORAGE: "yes" }).length).toBe(1);
  });
  it("requires complete storage config and an extractor secret", () => {
    expect(checkProductionEnv({ ...good, S3_BUCKET: undefined }).some((x) => x.includes("must all be set"))).toBe(true);
    expect(checkProductionEnv({ ...good, S3_BUCKET: undefined, S3_ACCESS_KEY_ID: undefined, S3_SECRET_ACCESS_KEY: undefined }).some((x) => x.includes("Object storage"))).toBe(true);
    expect(checkProductionEnv({ ...good, EXTRACTOR_SHARED_SECRET: undefined }).length).toBe(1);
  });
});