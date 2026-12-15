"""PDF (PyMuPDF + pdfplumber fallback + optional PaddleOCR) and DOCX readers."""
from __future__ import annotations

import io
import logging

from .textparse import parse_text

log = logging.getLogger("extractor")
MIN_TEXT_CHARS = 25  # fewer characters than this on a page => treat the page as a scan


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
    ocr_ok = _ocr_available()
    scanned = 0
    for i, page in enumerate(doc, start=1):
        text = page.get_text("text") or ""
        if len(text.strip()) < MIN_TEXT_CHARS:
            scanned += 1
            if ocr_ok:
                text = _ocr_page(page)
                used_ocr = True
            else:
                try:  # second opinion from pdfplumber before giving up on the page
                    import pdfplumber

                    with pdfplumber.open(io.BytesIO(data)) as pl:
                        text = pl.pages[i - 1].extract_text() or ""
                except Exception:
                    text = ""
        pages.append((i, text))
    if scanned and not used_ocr and all(len(t.strip()) < MIN_TEXT_CHARS for _, t in pages):
        warnings.append("This looks like a scanned PDF and OCR is not installed on the extractor. Rebuild it with WITH_OCR=true or upload a text-based PDF / CSV.")
    elif scanned:
        warnings.append(f"{scanned} page(s) had no selectable text" + (" and were read with OCR." if used_ocr else "; they were skipped."))
    return pages, warnings, used_ocr, total


def read_docx(data: bytes) -> list[tuple[int, str]]:
    import docx

    d = docx.Document(io.BytesIO(data))
    return [(1, "\n".join(p.text for p in d.paragraphs))]


def parse_pdf(data: bytes) -> tuple[list[dict], list[str], int]:
    pages, warnings, ocr, total = read_pdf(data)
    questions, more = parse_text(pages, ocr=ocr)
    return questions, warnings + more, total


def parse_docx(data: bytes) -> tuple[list[dict], list[str], int]:
    questions, warnings = parse_text(read_docx(data))
    return questions, warnings, 1
