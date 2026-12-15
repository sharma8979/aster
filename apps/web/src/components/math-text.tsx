import katex from "katex";
import "katex/dist/katex.min.css";
import { splitMath } from "@/lib/math";

/** Renders text containing $inline$ / $$display$$ LaTeX. Plain text stays plain (React-escaped); only KaTeX output is injected. */
export function MathText({ text }: { text: string }) {
  if (!text.includes("$")) return <>{text}</>;
  return (
    <>
      {splitMath(text).map((s, i) => {
        if (s.kind === "text") return <span key={i}>{s.value}</span>;
        let html: string;
        try {
          // trust:false blocks \href/\includegraphics etc.; a bad formula falls back to its source instead of breaking the page.
          html = katex.renderToString(s.value, { displayMode: s.kind === "display", throwOnError: true, trust: false, strict: "ignore", maxSize: 20, maxExpand: 500 });
        } catch {
          return <span key={i}>{s.kind === "display" ? `$$${s.value}$$` : `$${s.value}$`}</span>;
        }
        return <span key={i} className={s.kind === "display" ? "block my-2 overflow-x-auto" : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </>
  );
}
