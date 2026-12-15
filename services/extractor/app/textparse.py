"""Heuristic parser: plain text of a PDF/DOCX -> candidate questions.

Supported layout (the common exam-paper style):

    1. Statement over one or more lines
    (A) option   (B) option   ...        # or A) / A. / one option per line
    Ans: B                                # optional; or an "Answer Key" section at the end
    Explanation: ...                      # optional

Anything the parser is unsure about is recorded as an *issue* on the question so the admin review
screen can flag it. The parser never guesses an answer.
"""
from __future__ import annotations

import re

from .models import LABELS, build_question

Q_START = re.compile(r"^\s*(?:Q(?:uestion)?\.?\s*)?(\d{1,4})\s*[.)\]:]\s+(?=\S)", re.IGNORECASE)
OPT_MARK = re.compile(r"(?:(?<=\s)|^)\(?([A-Fa-f])[.)]\s*(?=\S)")
ANS_INLINE = re.compile(r"(?is)\b(?:correct\s+)?ans(?:wer)?\s*[:\-=]\s*\(?\s*([A-Fa-f](?:\s*[,;&/\s]\s*[A-Fa-f])*)\s*\)?\s*(?=$|\n|\.|\s{2,}|explanation|solution)")
EXPL = re.compile(r"(?is)\b(?:explanation|solution|sol)\s*[:.\-]\s*(.+)$")
KEY_HEADER = re.compile(r"(?im)^\s*(?:answer\s*key|answers?|key)\s*:?\s*$")
KEY_PAIR = re.compile(r"(\d{1,4})\s*[.)\-:=]?\s*\(?([A-Fa-f](?:\s*[,;&/]\s*[A-Fa-f])*)\)?(?=\s|$|[,;])")


def split_answer_key(lines: list[tuple[int, str]]) -> tuple[list[tuple[int, str]], dict[str, list[str]]]:
    """Detach a trailing 'Answer Key' section and return (body_lines, {question_no: [labels]})."""
    idx = [i for i, (_, ln) in enumerate(lines) if KEY_HEADER.match(ln)]
    if not idx:
        return lines, {}
    cut = idx[-1]
    tail = "\n".join(ln for _, ln in lines[cut + 1:])
    pairs = {n: [x.upper() for x in re.findall(r"[A-Fa-f]", ans)] for n, ans in KEY_PAIR.findall(tail)}
    # Only treat it as a key if it really looks like one (several pairs) to avoid eating real content.
    if len(pairs) < 2:
        return lines, {}
    return lines[:cut], pairs

def _split_blocks(lines: list[tuple[int, str]]) -> list[tuple[str, int, list[str]]]:
    """Group lines into [(number, page, lines)] using sequential question numbers."""
    blocks: list[tuple[str, int, list[str]]] = []
    expected = 1
    for page, line in lines:
        m = Q_START.match(line)
        if m:
            n = int(m.group(1))
            starts_first = not blocks and n in (0, 1)
            if starts_first or (blocks and n == expected):
                blocks.append((str(n), page, [line[m.end():]]))
                expected = n + 1
                continue
        if blocks:
            blocks[-1][2].append(line)
    return blocks


def _split_options(body: str) -> tuple[str, list[str]]:
    marks = [(m.start(), m.end(), m.group(1).upper()) for m in OPT_MARK.finditer(body)]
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
    if not best:
        return body, []
    stem = body[: best[0][0]]
    opts: list[str] = []
    for i, (_, end, _) in enumerate(best):
        stop = best[i + 1][0] if i + 1 < len(best) else len(body)
        opts.append(body[end:stop])
    return stem, opts


def parse_text(pages: list[tuple[int, str]], *, ocr: bool = False) -> tuple[list[dict], list[str]]:
    warnings: list[str] = []
    all_lines = [(page, ln.rstrip()) for page, text in pages for ln in text.splitlines()]
    lines, key = split_answer_key(all_lines)
    blocks = _split_blocks(lines)
    if not blocks:
        warnings.append("No numbered questions were recognised. Expected a layout like '1. Question text' followed by (A)/(B)/(C)/(D) options.")
        return [], warnings

    out: list[dict] = []
    for number, page, blines in blocks:
        raw = "\n".join(blines).strip()
        explanation = None
        em = EXPL.search(raw)
        if em:
            explanation, raw = em.group(1), raw[: em.start()]
        inline = ANS_INLINE.search(raw)
        correct: list[str] = []
        if inline:
            correct = [x.upper() for x in re.findall(r"[A-Fa-f]", inline.group(1))]
            raw = raw[: inline.start()] + raw[inline.end():]
        elif number in key:
            correct = key[number]
        stem, opts = _split_options(raw)
        q = build_question(number=number, statement=stem.replace("\n", " "), options=[o.replace("\n", " ") for o in opts], correct=correct, explanation=explanation, page=page, ocr=ocr)
        out.append(q)

    found = [int(q["number"]) for q in out if q["number"] and q["number"].isdigit()]
    if found and max(found) != len(found):
        warnings.append("Question numbering has gaps - some questions may have been merged; check the highlighted ones.")
    return out, warnings
