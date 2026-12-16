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
    rf"(?is)\b(?:correct\s+(?:answer|option|choice)|right\s+(?:answer|option)|(?:ans(?:wer)?\s*)?key|ans(?:wer)?)"
    rf"(?:\s+is\s*[:\-=]?|\s*[:\-=.])\s*(?:option\s*)?\(?\s*({_TOKEN}(?:{_SEP}{_TOKEN})*)\s*\)?"
    r"\s*(?=$|\n|\.|\s{2,}|explanation|solution)"
)
# A whole line that states the answer: "Answer: B", "Ans. (b)", "Correct Answer: (B) Paris", "Sol. Ans: B. Paris is ..."
ANS_LINE = re.compile(
    r"(?im)^[ \t]*(?P<sol>sol(?:ution)?[.:\-– ]*)?"
    r"(?:correct\s+(?:answer|option|choice)|right\s+(?:answer|option|choice)|ans(?:wer)?(?:[ \t]*key)?|key)\b[ \t]*(?:is\b)?[ \t]*[:\-–=.]?[ \t]*(?P<rest>.*)$"
)
ANS_REST = re.compile(rf"^\(?\s*(?P<tok>{_TOKEN}(?:{_SEP}{_TOKEN})*)\s*(?P<sep>[).:\-–,]?)(?P<tail>.*)$")
# Marks printed on the correct option itself: a tick, "(correct)", an arrow, or a star.
MARK_TICK = re.compile(r"^\s*[✓✔✅☑√]\s*|\s*[✓✔✅☑√]\s*$")
MARK_WORD = re.compile(r"(?i)\s*(?:\((?:correct|right|ans(?:wer)?|true answer)\)|\[(?:correct|right|ans(?:wer)?)\]|<-{1,}\s*(?:correct|ans(?:wer)?)?|<={1,}|←|-{1,2}>\s*correct)\s*$")
MARK_STAR = re.compile(r"^\s*\*(?=\S)|(?<=\S)\s+\*+\s*$|(?<=\S)\*\s*$")
TOKEN_RE = re.compile(r"(?<![A-Za-z])[A-Fa-f1-6](?![A-Za-z])")
EXPL = re.compile(r"(?is)\b(?:explanation|solution|rationale|sol)\s*[:.\-]\s*(.+)$")
# "Why A is correct: ..." / "Why others are incorrect: ..." blocks that follow the options (common in study material)
EXPL_WHY = re.compile(r"(?is)\bwhy\s+(?:(?P<opt>[A-Fa-f])|the\s+(?:other|rest)s?|others?)\s+(?:option\s+)?(?:is|are)\s+(?:correct|right|incorrect|wrong)\b.*$")
WHY_CORRECT = re.compile(r"(?i)^\s*why\s+(?:option\s+)?\(?([A-Fa-f])\)?\s+is\s+(?:correct|right)\b")
# Section headings and range lines that sit between questions: "Number Systems & Codes (Q1-10)", "PART B: LINUX", "Q1 - Q10"
HEADING = re.compile(r"(?i)^\s*(?:part\s+[A-Z0-9]+\b.*|.*\(\s*Q\.?\s*\d+\s*[-–]\s*(?:Q\.?\s*)?\d+\s*\)\s*|section\s+[A-Z0-9]+\s*[:.\-–].*)$")
Q_RANGE = re.compile(r"(?i)^\s*Q(?:uestions?)?\.?\s*\d+\s*[-–]\s*(?:Q\.?\s*)?\d+\b")
KEY_HEADER = re.compile(r"(?im)^\s*(?:answer\s*keys?|answers?|ans\.?\s*key|key)\s*(?:[:\-–]|\([^)]*\))?\s*:?\s*$")
KEY_HEADER_INLINE = re.compile(r"(?im)^\s*(?:answer\s*keys?|answers?|ans\.?\s*key|key)\s*[:\-–]\s*(\d.*)$")
KEY_PAIR = re.compile(r"(?:Q\.?\s*)?(\d{1,4})\s*[.)\-:=]?\s*\(?([A-Fa-f](?:\s*[,;&/]\s*[A-Fa-f])*)\)?(?=\s|$|[,;])")

LOOKAHEAD_LINES = 14
MAX_STEM = 1500
MAX_OPTION = 600


def split_answer_key(lines: list[tuple[int, str]]) -> tuple[list[tuple[int, str]], list[tuple[str, list[str]]]]:
    """Detach a trailing 'Answer Key' section and return (body_lines, [(question_no, [labels])])."""
    def inline(ln: str) -> str | None:
        # "Answers: 1-B, 2-C, 3-A" on one line (needs several pairs, so a lone "Answer: 2" is not mistaken for a key)
        m = KEY_HEADER_INLINE.match(ln)
        return m.group(1) if m and len(KEY_PAIR.findall(m.group(1))) >= 2 else None

    idx = [i for i, (_, ln) in enumerate(lines) if KEY_HEADER.match(ln) or inline(ln)]
    if not idx:
        return lines, []
    cut = idx[-1]
    head_rest = inline(lines[cut][1])
    tail = "\n".join(([head_rest] if head_rest else []) + [ln for _, ln in lines[cut + 1:]])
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
    if not m or Q_RANGE.match(line):  # "Q1 - Q10" in a contents table is a range, not question 1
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
    # A paper that numbers its questions "Q1." / "Question 1" uses plain "1." for other lists (introductions,
    # syllabus notes, explanations). Then only the "Q" style starts a question.
    q_style = bare_style = 0
    for _, ln in lines:
        m = Q_START.match(ln)
        if m and not Q_RANGE.match(ln):
            if m.group(1):
                q_style += 1
            else:
                bare_style += 1
    q_only = q_style >= 5 and q_style >= 2 * bare_style
    for idx, (page, line) in enumerate(lines):
        st = _start_number(line)
        if st and q_only and not Q_START.match(line).group(1):
            st = None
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


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()


def _pull_answer_line(raw: str) -> tuple[str, str | None, str | None]:
    """Remove the line that states the answer so it can never end up inside an option.

    Returns (raw_without_line, answer_tokens, explanation_from_line). Handles lines such as
    "Answer: B", "Ans. (b)", "Correct Answer: (B) Paris", "Sol. Ans: B. Paris is the capital".
    """
    lines = raw.split("\n")
    for i in range(len(lines) - 1, -1, -1):
        m = ANS_LINE.match(lines[i])
        if not m:
            continue
        rest = m.group("rest").strip()
        r = ANS_REST.match(rest)
        if not r:
            continue
        tail = r.group("tail").strip()
        # "Answer: A cat ..." is a sentence, not a key: the letters must be followed by ) . : - or nothing
        if tail and not r.group("sep") and not rest.startswith("("):
            continue
        # What follows the letter on this line ("D - Application software helps...") and any wrapped lines after it
        # are the explanation: the answer line closes the options, so none of it may stay inside option D.
        after = [ln.strip() for ln in lines[i + 1:] if ln.strip()]
        expl = " ".join(([tail.lstrip(".:-– ").strip()] if tail else []) + after).strip()
        del lines[i:]
        return "\n".join(lines), r.group("tok"), expl or None
    return raw, None, None


def _answer_by_text(raw: str) -> tuple[str, str | None]:
    """'Correct Answer: Paris' (no letter): match the text against the options and drop that line."""
    lines = raw.split("\n")
    _, opts, _ = _split_options(raw)
    options = {_norm(o): i for i, o in enumerate(opts) if _norm(o)}
    for i in range(len(lines) - 1, -1, -1):
        m = ANS_LINE.match(lines[i])
        if not m:
            continue
        key = _norm(m.group("rest"))
        if key and key in options:
            del lines[i]
            return "\n".join(lines), LABELS[options[key]]
    return raw, None


def _strip_marks(opts: list[str]) -> tuple[list[str], list[str]]:
    """Remove ticks / '(correct)' / arrows / stars printed inside options; return (clean options, labels they marked)."""
    clean_opts: list[str] = []
    marked: list[str] = []
    for i, o in enumerate(opts):
        t, hit = o.strip(), False
        for rx in (MARK_TICK, MARK_WORD):
            new = rx.sub("", t)
            if new != t:
                t, hit = new.strip(), True
        clean_opts.append(t)
        if hit:
            marked.append(LABELS[i])
    # a star only counts when it singles some options out (so "a*b" or a footnote star on every option is left alone)
    starred = [i for i, o in enumerate(opts) if MARK_STAR.search(o.strip())]
    if starred and len(starred) < len(opts) and not marked:
        for i in starred:
            clean_opts[i] = MARK_STAR.sub("", opts[i].strip()).strip()
            marked.append(LABELS[i])
    return clean_opts, marked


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
        raw = "\n".join(ln for ln in blines if not HEADING.match(ln)).strip()
        explanation = None
        # the answer line goes first: it must not be swallowed by an option or by "Sol. Ans: ..." as an explanation
        raw, line_tokens, line_expl = _pull_answer_line(raw)
        text_label = None
        if line_tokens is None:
            raw, text_label = _answer_by_text(raw)
        em, ew = EXPL.search(raw), EXPL_WHY.search(raw)
        why_label = None
        if ew and (not em or ew.start() < em.start()):
            explanation, raw = ew.group(0), raw[: ew.start()]
            wc = WHY_CORRECT.match(explanation)
            why_label = wc.group(1).upper() if wc else None
        elif em:
            explanation, raw = em.group(1), raw[: em.start()]
        explanation = explanation or line_expl
        if explanation:
            explanation = re.sub(r"(?i)^(?:explanation|solution|rationale|sol)\s*[:.\-]\s*", "", explanation.strip())
        inline = ANS_INLINE.search(raw)
        answer_text = line_tokens
        if answer_text is None and inline:
            answer_text = inline.group(1)
            raw = raw[: inline.start()] + raw[inline.end():]
        stem, opts, style = _split_options(raw)
        opts, marked = _strip_marks(opts)
        if answer_text is not None:
            correct = _tokens_to_labels(answer_text, style)
        elif text_label:
            correct = [text_label]
        elif marked:
            correct = marked
        elif why_label:
            correct = [why_label]
        elif key_pairs:
            correct = key_pairs[pos][1] if positional else key_by_number.get(number, [])
        else:
            correct = []
        if explanation and correct:
            # "Correct Answer: (B) Paris" leaves "Paris" behind: that is the option again, not an explanation
            ci = LABELS.index(correct[0]) if correct[0] in LABELS else -1
            if 0 <= ci < len(opts) and _norm(explanation) == _norm(opts[ci]):
                explanation = None
        q = build_question(number=number, statement=stem.replace("\n", " "), options=[o.replace("\n", " ") for o in opts], correct=correct, explanation=explanation, page=page, ocr=ocr)
        if marked and (answer_text is not None or text_label) and sorted(correct) != sorted(marked):
            q["issues"].append("The marked option differs from the stated answer - check which is right")
            q["confidence"] = round(max(0.0, q["confidence"] - 0.25), 2)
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
