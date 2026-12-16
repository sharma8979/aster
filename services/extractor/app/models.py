"""Standardised intermediate format shared with the Next.js app (see apps/web/src/lib/extraction.ts)."""
from __future__ import annotations

import re
from typing import Any

LABELS = "ABCDEF"


def clean(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"[ \t]+", " ", re.sub(r"\r\n?", "\n", str(text))).strip()


def build_question(
    *,
    number: str | int | None,
    statement: str,
    options: list[str],
    correct: list[str],
    explanation: str | None = None,
    subject: str | None = None,
    topic: str | None = None,
    difficulty: str | None = None,
    marks: float | None = None,
    negative_marks: float | None = None,
    page: int | None = None,
    ocr: bool = False,
) -> dict[str, Any]:
    """Build one candidate question and record everything a human reviewer should double-check."""
    statement = clean(statement)
    opts = [clean(o) for o in options if clean(o)]
    opts = opts[: len(LABELS)]
    issues: list[str] = []
    confidence = 1.0

    if len(statement) < 3:
        issues.append("Question text is missing or too short")
        confidence -= 0.5
    if len(opts) < 2:
        issues.append("Fewer than two options were found")
        confidence -= 0.4
    if len(set(opts)) != len(opts):  # case matters: "ddp" and "ddP", "-r" and "-R" are different answers
        issues.append("Duplicate option text")
        confidence -= 0.15

    correct_idx = sorted({LABELS.index(c) for c in correct if c in LABELS and LABELS.index(c) < len(opts)})
    if not correct_idx:
        issues.append("Correct answer not found")
        confidence -= 0.35
    elif len(correct_idx) == len(opts) and len(opts) > 1:
        issues.append("Every option is marked correct")
        confidence -= 0.2
    if ocr:
        issues.append("Read via OCR - verify the wording carefully")
        confidence -= 0.15

    diff = (difficulty or "").strip().upper()
    if diff not in {"EASY", "MEDIUM", "HARD"}:
        diff = "MEDIUM"

    lowered = [o.lower() for o in opts]
    qtype = "MULTI_MCQ" if len(correct_idx) > 1 else "SINGLE_MCQ"
    if len(opts) == 2 and set(lowered) == {"true", "false"}:
        qtype = "TRUE_FALSE"

    return {
        "number": str(number) if number is not None else None,
        "type": qtype,
        "statement": statement,
        "options": [{"label": LABELS[i], "text": t, "isCorrect": i in correct_idx} for i, t in enumerate(opts)],
        "explanation": clean(explanation) or None,
        "subject": clean(subject) or None,
        "topic": clean(topic) or None,
        "difficulty": diff,
        "marks": marks if marks and marks > 0 else None,
        "negativeMarks": negative_marks if negative_marks is not None and negative_marks >= 0 else None,
        "page": page,
        "confidence": round(max(0.0, min(1.0, confidence)), 2),
        "issues": issues,
    }
