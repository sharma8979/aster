"""CSV / XLSX question templates -> candidates (pandas)."""
from __future__ import annotations

import io
import re

import pandas as pd

from .models import LABELS, build_question

ALIASES = {
    "statement": ["question", "questions", "statement", "question_text", "question_statement", "q"],
    "correct": ["correct", "answer", "correct_answer", "correct_option", "correct_options", "ans", "key"],
    "explanation": ["explanation", "solution", "rationale"],
    "subject": ["subject", "section"],
    "topic": ["topic", "chapter"],
    "difficulty": ["difficulty", "level"],
    "marks": ["marks", "mark", "positive_marks", "points"],
    "negative": ["negative_marks", "negative", "negative_mark", "penalty"],
}


def _norm_header(h: object) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(h).strip().lower()).strip("_")


def _find(df_cols: dict[str, str], key: str) -> str | None:
    for alias in ALIASES[key]:
        if alias in df_cols:
            return df_cols[alias]
    return None


def _option_columns(cols: dict[str, str]) -> list[str]:
    found: list[str] = []
    for i, letter in enumerate(LABELS):
        for cand in (f"option_{letter.lower()}", f"option{letter.lower()}", f"opt_{letter.lower()}", letter.lower(), f"option_{i + 1}", f"option{i + 1}", f"opt{i + 1}"):
            if cand in cols:
                found.append(cols[cand])
                break
    return found


def _num(v: object) -> float | None:
    try:
        f = float(str(v).strip())
        return None if pd.isna(f) else f
    except (TypeError, ValueError):
        return None


def _correct_labels(raw: str, options: list[str]) -> list[str]:
    raw = raw.strip()
    if not raw:
        return []
    tokens = [t for t in re.split(r"[;,|/&\s]+", raw) if t]
    out: list[str] = []
    for t in tokens:
        up = t.upper().strip("().")
        if len(up) == 1 and up in LABELS:
            out.append(up)
        elif up.isdigit() and 1 <= int(up) <= len(options):
            out.append(LABELS[int(up) - 1])
    if out:
        return out
    # the answer cell may contain the option text itself
    for i, o in enumerate(options):
        if o.strip().lower() == raw.lower():
            return [LABELS[i]]
    return []


def parse_table(data: bytes, kind: str) -> tuple[list[dict], list[str], int]:
    warnings: list[str] = []
    if kind == "csv":
        try:
            df = pd.read_csv(io.BytesIO(data), dtype=str, keep_default_na=False, encoding="utf-8-sig", sep=None, engine="python")
        except UnicodeDecodeError:
            df = pd.read_csv(io.BytesIO(data), dtype=str, keep_default_na=False, encoding="latin-1", sep=None, engine="python")
    else:
        df = pd.read_excel(io.BytesIO(data), dtype=str, keep_default_na=False, engine="openpyxl")

    cols = {_norm_header(c): c for c in df.columns}
    stmt_col = _find(cols, "statement")
    opt_cols = _option_columns(cols)
    if stmt_col is None or len(opt_cols) < 2:
        raise ValueError(
            "Could not find the required columns. Expected 'question' and at least two option columns "
            "(option_a, option_b, ...) plus a 'correct' column."
        )
    correct_col, expl_col = _find(cols, "correct"), _find(cols, "explanation")
    subj_col, topic_col, diff_col = _find(cols, "subject"), _find(cols, "topic"), _find(cols, "difficulty")
    marks_col, neg_col = _find(cols, "marks"), _find(cols, "negative")
    if correct_col is None:
        warnings.append("No 'correct' column - every question will need its answer set during review")

    out: list[dict] = []
    for idx, row in df.iterrows():
        statement = str(row[stmt_col]).strip()
        opts = [str(row[c]).strip() for c in opt_cols]
        if not statement and not any(opts):
            continue  # fully blank row
        correct = _correct_labels(str(row[correct_col]), [o for o in opts if o]) if correct_col else []
        out.append(
            build_question(
                number=int(idx) + 1, statement=statement, options=opts, correct=correct,
                explanation=str(row[expl_col]) if expl_col else None,
                subject=str(row[subj_col]) if subj_col else None,
                topic=str(row[topic_col]) if topic_col else None,
                difficulty=str(row[diff_col]) if diff_col else None,
                marks=_num(row[marks_col]) if marks_col else None,
                negative_marks=_num(row[neg_col]) if neg_col else None,
            )
        )
    return out, warnings, 1
