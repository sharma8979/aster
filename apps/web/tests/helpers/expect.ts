import assert from "node:assert/strict";

/** Tiny expect() over node:assert so tests read naturally and run on the built-in runner. */
function build(actual: unknown, negate: boolean) {
  const check = (fn: () => void, passMsg: string) => {
    let threw = false;
    try { fn(); } catch { threw = true; }
    if (negate ? !threw : threw) assert.fail(negate ? `expected NOT: ${passMsg}` : `expected: ${passMsg}`);
  };
  return {
    toBe: (e: unknown) => check(() => assert.strictEqual(actual, e), `${String(actual)} toBe ${String(e)}`),
    toEqual: (e: unknown) => check(() => assert.deepStrictEqual(actual, e), `${JSON.stringify(actual)} toEqual ${JSON.stringify(e)}`),
    toBeNull: () => check(() => assert.strictEqual(actual, null), `${String(actual)} toBeNull`),
    toBeTruthy: () => check(() => assert.ok(actual), `${String(actual)} truthy`),
    toBeGreaterThan: (e: number) => check(() => assert.ok((actual as number) > e), `${String(actual)} > ${e}`),
    toBeCloseTo: (e: number, digits = 2) => check(() => assert.ok(Math.abs((actual as number) - e) < 10 ** -digits / 2), `${String(actual)} ≈ ${e}`),
    toMatch: (re: RegExp) => check(() => assert.match(String(actual), re), `${String(actual)} toMatch ${re}`),
    toContain: (e: unknown) => check(() => assert.ok(typeof actual === "string" ? actual.includes(e as string) : (actual as unknown[]).includes(e)), `contains ${String(e)}`),
    toHaveLength: (n: number) => check(() => assert.strictEqual((actual as { length: number }).length, n), `length ${n}`),
  };
}

export function expect(actual: unknown) {
  return Object.assign(build(actual, false), { not: build(actual, true) });
}
