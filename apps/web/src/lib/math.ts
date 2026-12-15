export type Segment = { kind: "text" | "inline" | "display"; value: string };

/**
 * Split text into plain and LaTeX segments. `$x^2$` is inline, `$$...$$` is display, `\$` is a literal dollar.
 * Prices stay text: an opening `$` must be followed by a non-space and the closing `$` must follow a non-space and
 * must not be directly followed by a digit ("costs $5 and $10" is not math).
 */
export function splitMath(input: string): Segment[] {
  const out: Segment[] = [];
  let text = "";
  const flush = () => { if (text) { out.push({ kind: "text", value: text }); text = ""; } };
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "\\" && input[i + 1] === "$") { text += "$"; i += 2; continue; }
    if (ch === "$") {
      const display = input[i + 1] === "$";
      const open = i + (display ? 2 : 1);
      let j = open;
      let end = -1;
      while (j < input.length) {
        if (input[j] === "\\") { j += 2; continue; }
        if (input[j] === "$" && (!display || input[j + 1] === "$")) { end = j; break; }
        j++;
      }
      if (end > open) {
        const body = input.slice(open, end);
        const after = input[end + (display ? 2 : 1)];
        const valid = display
          ? body.trim().length > 0
          : !/^\s/.test(body) && !/\s$/.test(body) && !(after !== undefined && /\d/.test(after)) && !body.includes("\n\n");
        if (valid) { flush(); out.push({ kind: display ? "display" : "inline", value: body }); i = end + (display ? 2 : 1); continue; }
      }
    }
    text += ch; i++;
  }
  flush();
  return out;
}
