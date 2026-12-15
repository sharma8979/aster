"""Heuristic parser: plain text of a PDF/DOCX -> candidate questions.

Supported layouts (the common exam-paper styles):

    1. Statement over one or more lines          Q1. / Q.1 / Question 1: / 1) are accepted too
    (A) option   (B) option   ...                # or A) / A. / a) / (1) (2) (3) (4) / one option per line
    Ans: B                                       # or "Correct answer: (b)", "Answer is B", "Ans: 2" for (1)-(4) options
    Explanation: ...                             # optional; or an "Answer Key" section at the end

Anything the parser is unsure about is recorded as an *issue* on the question so the admin review
screen can flag it. The parser never guesses an answer.
"""
from __future__ import annotations

import re

from .models import LABELS, build_question

Q_START = re.compile(
    r"^\s*(?:Q(?:uestion)?\.?\s*(\d{1,4})\s*[.)\]:\-]?\s+|(\d{1,4})\s*[.)\]:]\s+)(?=\S)",
    re.IGNORECASE,
)
OPT_LETTER = re.compile(r"(?:(?<=\s)|^)\(?([A-Fa-f])[.)]\s*(?=\S)")
OPT_NUMBER = re.compile(r"(?:(?<=\s)|^)\(([1-6])\)\s*(?=\S)")
_SEP = r"(?:\s*(?:,|;|&|/|\band\b|\bor\b)\s*|\s+)"
_TOKEN = r"[A-Fa-f1-6]"
ANS_INLINE = re.compile(
    rf"(?is)\b(?:correct\s+(?:answer|option|choice)|right\s+(?:answer|option)|ans(?:wer)?|key)"
    rf"(?:\s+is\s*[:\-=]?|\s*[:\-=.])\s*(?:option\s*)?\(?\s*({_TOKEN}(?:{_SEP}{_TOKEN})*)\s*\)?"
    r"\s*(?=$|\n|\.|\s{2,}|explanation|solution)"
)
TOKEN_RE = re.compile(r"(?<![A-Za-z])[A-Fa-f1-6](?![A-Za-z])")
EXPL = re.compile(r"(?is)\b(?:explanation|solution|sol)\s*[:.\-]\s*(.+)$")
KEY_HEADER = re.compile(r"(?im)^\s*(?:answer\s*keys?|answers?|ans\.?\s*key|key)\s*(?:[:\-–]|\([^)]*\))?\s*:?\s*$")
KEY_PAIR = re.compile(r"(?:Q\.?\s*)?(\d{1,4})\s*[.)\-:=]?\s*\(?([A-Fa-f](?:\s*[,;&/]\s*[A-Fa-f])*)\)?(?=\s|$|[,;])")

LOOKAHEAD_LINES = 14
MAX_STEM = 1500
MAX_OPTION = 600


def split_answer_key(lines: list[tuple[int, str]]) -> tuple[list[tuple[int, str]], list[tuple[str, list[str]]]]:
    """Detach a trailing 'Answer Key' section and return (body_lines, [(question_no, [labels])])."""
    idx = [i for i, (_, ln) in enumerate(lines) if KEY_HEADER.match(ln)]
    if not idx:
        return lines, []
    cut = idx[-1]
    tail = "\n".join(ln for _, ln in lines[cut + 1:])
    pairs = [(n, [x.upper() for x in re.findall(r"[A-Fa-f]", ans)]) for n, ans in KEY_PAIR.findall(tail)]
    # Only treat it as a key if it really looks like one (several pairs) to avoid eating real content.
    if len(pairs) < 2:
        return lines, []
    return lines[:cut], pairs


def _chain(marks: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
    best: list[tuple[int, int, str]] = []
    for i, (_, _, lab) in enumerate(marks):
        if lab != "A":
            continue
        chain = [marks[i]]
        for nxt in marks[i + 1:]:
            if len(chain) < len(LABELS) and nxt[2] == LABELS[len(chain)]:
                chain.append(nxt)
        if len(chain) >= 2:
            best = chain  # keep the last A that starts a valid chain (statements may mention "(A)")
    return best


def _split_options(body: str) -> tuple[str, list[str], str]:
    """Return (stem, options, style) where style is 'letter' or 'number'."""
    style = "letter"
    marks = [(m.start(), m.end(), m.group(1).upper()) for m in OPT_LETTER.finditer(body)]
    best = _chain(marks)
    if not best:
        style = "number"
        marks = [(m.start(), m.end(), LABELS[int(m.group(1)) - 1]) for m in OPT_NUMBER.finditer(body)]
        best = _chain(marks)
    if not best:
        return body, [], "letter"
    stem = body[: best[0][0]]
    opts: list[str] = []
    for i, (_, end, _) in enumerate(best):
        stop = best[i + 1][0] if i + 1 < len(best) else len(body)
        opts.append(body[end:stop])
    return stem, opts, style


def _start_number(line: str) -> tuple[int, int] | None:
    m = Q_START.match(line)
    if not m:
        return None
    return int(m.group(1) or m.group(2)), m.end()


def _looks_like_question(lines: list[tuple[int, str]], idx: int) -> bool:
    """True when the lines following `idx` (up to the next numbered line) contain an option chain."""
    parts = [lines[idx][1]]
    for _, ln in lines[idx + 1: idx + 1 + LOOKAHEAD_LINES]:
        if _start_number(ln):
            break
        parts.append(ln)
    return len(_split_options("\n".join(parts))[1]) >= 2


def _split_blocks(lines: list[tuple[int, str]]) -> list[tuple[str, int, list[str]]]:
    """Group lines into [(number, page, lines)].

    Numbers normally run 1, 2, 3 ... A line is also accepted when numbering skips ahead by up to 2
    (a lost number), when the paper starts at a number other than 1, or when a new section restarts
    at 1 - but only if what follows really looks like a question with options.
    """
    blocks: list[tuple[str, int, list[str]]] = []
    expected = 1
    for idx, (page, line) in enumerate(lines):
        st = _start_number(line)
        if st:
            n, end = st
            accept = (not blocks and n in (0, 1)) or (blocks and n == expected)
            if not accept:
                plausible = (not blocks) or (expected < n <= expected + 2) or (n == 1 and expected > 2)
                accept = plausible and _looks_like_question(lines, idx)
            if accept:
                blocks.append((str(n), page, [line[end:]]))
                expected = n + 1
                continue
        if blocks:
            blocks[-1][2].append(line)
    return blocks


def _tokens_to_labels(s: str, style: str) -> list[str]:
    out: list[str] = []
    for t in TOKEN_RE.findall(s):
        if t.isdigit():
            if style == "number":
                out.append(LABELS[int(t) - 1])
        else:
            out.append(t.upper())
    return out


def parse_text(pages: list[tuple[int, str]], *, ocr: bool = False) -> tuple[list[dict], list[str]]:
    warnings: list[str] = []
    all_lines = [(page, ln.rstrip()) for page, text in pages for ln in text.splitlines()]
    lines, key_pairs = split_answer_key(all_lines)
    blocks = _split_blocks(lines)
    if not blocks:
        warnings.append("No numbered questions were recognised. Expected a layout like '1. Question text' followed by (A)/(B)/(C)/(D) options.")
        return [], warnings

    key_by_number = {n: ans for n, ans in key_pairs}
    positional = len(key_pairs) == len(blocks)  # also correct when numbering restarts per section

    out: list[dict] = []
    for pos, (number, page, blines) in enumerate(blocks):
        raw = "\n".join(blines).strip()
        explanation = None
        em = EXPL.search(raw)
        if em:
            explanation, raw = em.group(1), raw[: em.start()]
        inline = ANS_INLINE.search(raw)
        answer_text = None
        if inline:
            answer_text = inline.group(1)
            raw = raw[: inline.start()] + raw[inline.end():]
        stem, opts, style = _split_options(raw)
        if answer_text is not None:
            correct = _tokens_to_labels(answer_text, style)
        elif key_pairs:
            correct = key_pairs[pos][1] if positional else key_by_number.get(number, [])
        else:
            correct = []
        q = build_question(number=number, statement=stem.replace("\n", " "), options=[o.replace("\n", " ") for o in opts], correct=correct, explanation=explanation, page=page, ocr=ocr)
        if len(q["statement"]) > MAX_STEM or any(len(o["text"]) > MAX_OPTION for o in q["options"]):
            q["issues"].append("Unusually long text - two questions may have been merged")
            q["confidence"] = round(max(0.0, q["confidence"] - 0.2), 2)
        out.append(q)

    found = [int(q["number"]) for q in out if q["number"] and q["number"].isdigit()]
    if found and found != list(range(found[0], found[0] + len(found))) and len(set(found)) == len(found):
        warnings.append("Question numbering has gaps - some questions may have been merged; check the highlighted ones.")
    if key_pairs and not positional and len(key_pairs) != len(blocks):
        warnings.append(f"The answer key lists {len(key_pairs)} answers but {len(blocks)} questions were found; answers were matched by question number.")
    return out, warnings
