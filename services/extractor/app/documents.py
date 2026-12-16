"""PDF (PyMuPDF + pdfplumber fallback + optional PaddleOCR) and DOCX readers.

Accuracy work lives here: reading order (two-column papers), repeated header/footer removal,
ligature clean-up, DOCX tables and auto-numbered lists. Efficiency: every page is read once, the
pdfplumber fallback opens the file lazily and only once, and page count is capped.
"""
from __future__ import annotations

import io
import logging
import os
import re
from collections import Counter

from .textparse import parse_text

log = logging.getLogger("extractor")
MIN_TEXT_CHARS = 25  # fewer characters than this on a page => treat the page as a scan
MAX_PAGES = int(os.getenv("MAX_PAGES", "400"))

_CHAR_FIXES = {
    "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl",
    "­": "", "​": "", "‌": "", "‍": "", "﻿": "",
    " ": " ", " ": " ", " ": " ",
}
_FIX_TABLE = str.maketrans(_CHAR_FIXES)
PAGE_NO = re.compile(r"^\s*(?:page\s*)?[-–—]?\s*\d{1,4}\s*(?:of\s*\d{1,4})?\s*[-–—]?\s*$", re.IGNORECASE)


def normalise(text: str) -> str:
    """Fix ligatures / invisible characters only. (No NFKC: it would turn x² into x2.)"""
    return text.translate(_FIX_TABLE)


def _ocr_available() -> bool:
    try:
        import paddleocr  # noqa: F401
        return True
    except Exception:  # pragma: no cover - optional dependency
        return False


_ocr_engine = None


def _ocr_page(page) -> str:  # pragma: no cover - needs the optional PaddleOCR model
    global _ocr_engine
    import numpy as np
    from paddleocr import PaddleOCR

    if _ocr_engine is None:
        _ocr_engine = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
    pix = page.get_pixmap(dpi=200)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    result = _ocr_engine.ocr(img[:, :, :3], cls=True)
    lines = []
    for block in result or []:
        for item in block or []:
            lines.append(item[1][0])
    return "\n".join(lines)


def _ordered_text(page) -> str:
    """Text in reading order. Detects two-column layouts so columns are not interleaved."""
    width = page.rect.width
    blocks = [b for b in page.get_text("blocks") if b[6] == 0 and b[4].strip()]
    if not blocks:
        return ""
    mid = width / 2
    left = [b for b in blocks if b[2] <= mid + width * 0.03]
    right = [b for b in blocks if b[0] >= mid - width * 0.03 and b not in left]
    spanning = [b for b in blocks if b not in left and b not in right]
    two_col = len(left) >= 2 and len(right) >= 2 and len(spanning) <= max(1, len(blocks) // 6)
    key = lambda b: (round(b[1], 0), b[0])  # noqa: E731
    if not two_col:
        ordered = sorted(blocks, key=key)
    else:
        col_top = min(b[1] for b in left + right)
        head = sorted([b for b in spanning if b[3] <= col_top + 2], key=key)
        tail = sorted([b for b in spanning if b not in head], key=key)
        ordered = head + sorted(left, key=key) + sorted(right, key=key) + tail
    return "\n".join(b[4].rstrip() for b in ordered)


def _strip_repeated(pages: list[tuple[int, str]]) -> tuple[list[tuple[int, str]], int]:
    """Drop running headers/footers (same text on many pages) and stand-alone page numbers."""
    if len(pages) < 3:
        cleaned = []
        removed = 0
        for no, text in pages:
            lines = text.splitlines()
            while lines and PAGE_NO.match(lines[-1]) and lines[-1].strip():
                lines.pop(); removed += 1
            cleaned.append((no, "\n".join(lines)))
        return cleaned, removed

    def sig(line: str) -> str:
        return re.sub(r"\d+", "#", line.strip().lower())

    counts: Counter[str] = Counter()
    for _, text in pages:
        edge = [ln for ln in text.splitlines() if ln.strip()]
        for ln in {sig(x) for x in edge[:3] + edge[-3:]}:
            if ln:
                counts[ln] += 1
    threshold = max(3, int(len(pages) * 0.5))
    content_like = re.compile(r"^\W*(?:\(?[a-f][.)]|ans(?:wer)?\b|#\s*[.)\]:]|q\.?\s*#)")  # never strip real question content
    repeated = {s for s, n in counts.items() if n >= threshold and len(s) < 90 and not content_like.match(s)}
    out: list[tuple[int, str]] = []
    removed = 0
    for no, text in pages:
        lines = text.splitlines()
        keep: list[str] = []
        nonblank = [i for i, ln in enumerate(lines) if ln.strip()]
        edge_idx = set(nonblank[:3] + nonblank[-3:])
        for i, ln in enumerate(lines):
            if i in edge_idx and (sig(ln) in repeated or PAGE_NO.match(ln)):
                removed += 1
                continue
            keep.append(ln)
        out.append((no, "\n".join(keep)))
    return out, removed


def read_pdf(data: bytes) -> tuple[list[tuple[int, str]], list[str], bool, int]:
    """Return ([(page_no, text)], warnings, used_ocr, total_pages)."""
    import fitz  # PyMuPDF

    warnings: list[str] = []
    pages: list[tuple[int, str]] = []
    used_ocr = False
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as e:
        raise ValueError(f"The PDF could not be opened ({e}). It may be corrupt or password-protected.") from e
    if doc.needs_pass:
        raise ValueError("The PDF is password-protected.")
    total = doc.page_count
    limit = min(total, MAX_PAGES)
    if total > MAX_PAGES:
        warnings.append(f"Only the first {MAX_PAGES} of {total} pages were read.")
    ocr_ok = _ocr_available()
    scanned = 0
    image_pages: list[int] = []
    plumber = None  # opened lazily, once
    for i in range(limit):
        page = doc[i]
        text = _ordered_text(page)
        if len(text.strip()) < MIN_TEXT_CHARS:
            scanned += 1
            if ocr_ok:
                text = _ocr_page(page)
                used_ocr = True
            else:
                try:  # second opinion from pdfplumber before giving up on the page
                    if plumber is None:
                        import pdfplumber

                        plumber = pdfplumber.open(io.BytesIO(data))
                    text = plumber.pages[i].extract_text() or ""
                except Exception:
                    text = ""
        elif page.get_images(full=False):
            image_pages.append(i + 1)
        pages.append((i + 1, normalise(text)))
    if plumber is not None:
        plumber.close()
    doc.close()

    pages, removed = _strip_repeated(pages)
    if scanned and not used_ocr and all(len(t.strip()) < MIN_TEXT_CHARS for _, t in pages):
        warnings.append("This looks like a scanned PDF and OCR is not installed on the extractor. Rebuild it with WITH_OCR=true or upload a text-based PDF / CSV.")
    elif scanned:
        warnings.append(f"{scanned} page(s) had no selectable text" + (" and were read with OCR." if used_ocr else "; they were skipped."))
    if image_pages:
        shown = ", ".join(map(str, image_pages[:10])) + ("…" if len(image_pages) > 10 else "")
        warnings.append(f"Pages with images or diagrams: {shown}. Figures are not extracted - check questions on those pages.")
    return pages, warnings, used_ocr, total


# ───────── DOCX ─────────
def _docx_lines(data: bytes) -> list[str]:
    """Paragraphs and table rows in document order; restores Word auto-numbering the text lacks."""
    import docx
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    d = docx.Document(io.BytesIO(data))
    lines: list[str] = []
    q_no = 0
    opt_no = 0

    def numbered(p: Paragraph) -> tuple[bool, int]:
        ppr = p._p.pPr
        if ppr is not None and ppr.numPr is not None:
            lvl = ppr.numPr.ilvl.val if ppr.numPr.ilvl is not None else 0
            return True, int(lvl or 0)
        name = (p.style.name if p.style is not None else "") or ""
        m = re.match(r"List Number(?:\s*(\d))?$", name)
        if m:
            return True, (int(m.group(1)) - 1) if m.group(1) else 0
        return False, 0

    for child in d.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            p = Paragraph(child, d)
            text = normalise(p.text).strip()
            if not text:
                continue
            is_num, lvl = numbered(p)
            if is_num and not re.match(r"^\s*(?:Q\.?\s*)?\d{1,4}\s*[.)\]:]|^\s*\(?[A-Fa-f][.)]", text):
                if lvl == 0:
                    q_no += 1; opt_no = 0
                    text = f"{q_no}. {text}"
                else:
                    text = f"({'ABCDEF'[opt_no % 6]}) {text}"; opt_no += 1
            lines.append(text)
        elif tag == "tbl":
            table = Table(child, d)
            for row in table.rows:
                seen: list[str] = []
                cells: list[str] = []
                for c in row.cells:  # merged cells repeat; keep each once
                    t = normalise(c.text).strip().replace("\n", " ")
                    if t and (not seen or t != seen[-1]):
                        cells.append(t)
                    seen.append(t)
                if cells:
                    lines.append("  ".join(cells))
    return lines


def read_docx(data: bytes) -> list[tuple[int, str]]:
    return [(1, "\n".join(_docx_lines(data)))]


def parse_pdf(data: bytes) -> tuple[list[dict], list[str], int]:
    pages, warnings, ocr, total = read_pdf(data)
    questions, more = parse_text(pages, ocr=ocr)
    return questions, warnings + more, total


def parse_docx(data: bytes) -> tuple[list[dict], list[str], int]:
    questions, warnings = parse_text(read_docx(data))
    return questions, warnings, 1


def parse_plain_text(data: bytes) -> tuple[list[dict], list[str], int]:
    """Plain .txt / .md question papers: same numbered-question layout as PDFs and Word files."""
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("latin-1")
    questions, warnings = parse_text([(1, normalise(text))])
    return questions, warnings, 1
