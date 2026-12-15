import { describe, it } from "node:test";
import katex from "katex";
import { expect } from "./helpers/expect";
import { splitMath } from "../src/lib/math";

describe("splitMath", () => {
  it("splits inline and display math from text", () => {
    expect(splitMath("Solve $x^2=4$ now")).toEqual([{ kind: "text", value: "Solve " }, { kind: "inline", value: "x^2=4" }, { kind: "text", value: " now" }]);
    expect(splitMath("$$\\frac{a}{b}$$")).toEqual([{ kind: "display", value: "\\frac{a}{b}" }]);
  });
  it("leaves prices, lone dollars and escaped dollars as text", () => {
    expect(splitMath("costs $5 and $10 total")).toEqual([{ kind: "text", value: "costs $5 and $10 total" }]);
    expect(splitMath("only one $ here")).toEqual([{ kind: "text", value: "only one $ here" }]);
    expect(splitMath("pay \\$5 or \\$6")).toEqual([{ kind: "text", value: "pay $5 or $6" }]);
    expect(splitMath("$ spaced $")).toEqual([{ kind: "text", value: "$ spaced $" }]);
  });
  it("handles several formulas and plain strings", () => {
    expect(splitMath("$a$ and $b$").map((s) => s.kind)).toEqual(["inline", "text", "inline"]);
    expect(splitMath("no math")).toEqual([{ kind: "text", value: "no math" }]);
    expect(splitMath("")).toEqual([]);
  });
});

describe("katex safety", () => {
  it("renders valid formulas and throws on invalid ones so the UI can fall back to source", () => {
    expect(katex.renderToString("x^2", { throwOnError: true, trust: false }).includes("katex")).toBe(true);
    let threw = false;
    try { katex.renderToString("\\frac{", { throwOnError: true, trust: false }); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it("does not let formulas inject links or scripts", () => {
    let html = "";
    try { html = katex.renderToString("\\href{javascript:alert(1)}{x}", { throwOnError: false, trust: false }); } catch { /* ok */ }
    expect(/href="javascript/i.test(html)).toBe(false);
    expect(html.includes("<script")).toBe(false);
  });
});
