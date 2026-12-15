import { describe, it } from "node:test";
import { expect } from "./helpers/expect";
import { hasMinRole, homeFor, requiredRoleForPath } from "@/lib/auth/rbac";
import { registerSchema } from "@/lib/validation/auth";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { rateLimit } from "@/lib/rate-limit";
import { formatPrice } from "@/lib/utils";

describe("rbac", () => {
  it("orders roles", () => {
    expect(hasMinRole("SUPER_ADMIN", "ADMIN")).toBe(true);
    expect(hasMinRole("ADMIN", "SUPER_ADMIN")).toBe(false);
    expect(hasMinRole("STUDENT", "ADMIN")).toBe(false);
    expect(hasMinRole(undefined, "STUDENT")).toBe(false);
  });
  it("maps paths and landing pages", () => {
    expect(requiredRoleForPath("/admin/users")).toBe("ADMIN");
    expect(requiredRoleForPath("/administrator")).toBeNull();
    expect(requiredRoleForPath("/dashboard")).toBe("STUDENT");
    expect(homeFor("ADMIN")).toBe("/admin");
    expect(homeFor("STUDENT")).toBe("/dashboard");
  });
});

describe("registerSchema", () => {
  it("normalizes email and accepts strong passwords", () => {
    const r = registerSchema.parse({ name: "Asha", email: " ASHA@Example.com ", password: "Passw0rdX" });
    expect(r.email).toBe("asha@example.com");
  });
  it("rejects weak passwords and ignores injected role", () => {
    expect(registerSchema.safeParse({ name: "Asha", email: "a@b.co", password: "weak" }).success).toBe(false);
    const r = registerSchema.parse({ name: "Asha", email: "a@b.co", password: "Passw0rdX", role: "SUPER_ADMIN" });
    expect("role" in r).toBe(false);
  });
});

describe("password", () => {
  it("hashes and verifies", async () => {
    const h = await hashPassword("Passw0rdX");
    expect(h).not.toContain("Passw0rdX");
    expect(await verifyPassword("Passw0rdX", h)).toBe(true);
    expect(await verifyPassword("nope", h)).toBe(false);
  });
});

describe("rateLimit", () => {
  it("blocks after the limit (memory fallback when Redis is unset)", async () => {
    const k = `t-${Math.random()}`;
    expect((await rateLimit(k, 2, 1000)).ok).toBe(true);
    expect((await rateLimit(k, 2, 1000)).ok).toBe(true);
    expect((await rateLimit(k, 2, 1000)).ok).toBe(false);
  });
});

describe("formatPrice", () => {
  it("formats paise as rupees", () => {
    expect(formatPrice(49900)).toMatch(/499/);
  });
});


