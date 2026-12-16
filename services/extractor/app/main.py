"""TestMaster extraction service. Stateless: bytes in, standardised candidate questions out.

Only the Next.js worker calls this, authenticated with a shared secret. Nothing is stored here.
"""
from __future__ import annotations

import hmac
import logging
import os
import time

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile

from .documents import parse_docx, parse_pdf, parse_plain_text
from .tabular import parse_table

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("extractor")

MAX_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(25 * 1024 * 1024)))
MAX_QUESTIONS = 2000
SECRET = os.getenv("EXTRACTOR_SHARED_SECRET", "")

app = FastAPI(title="TestMaster extractor", docs_url=None, redoc_url=None, openapi_url=None)


def sniff(data: bytes, name: str) -> str:
    """Decide the type from the bytes, not just the filename."""
    ext = name.lower().rsplit(".", 1)[-1] if "." in name else ""
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"PK\x03\x04"):  # zip container: xlsx or docx
        return "docx" if ext == "docx" else "xlsx"
    if ext == "csv":
        return "csv"
    if ext in ("txt", "md", "text"):
        if b"\x00" in data[:4096]:
            raise HTTPException(415, "This does not look like a text file.")
        return "txt"
    raise HTTPException(415, "Unsupported file type. Use PDF, DOCX, XLSX, CSV or TXT.")


@app.get("/health")
def health() -> dict:
    from .documents import _ocr_available

    return {"status": "ok", "ocr": _ocr_available()}


@app.post("/extract")
def extract(
    file: UploadFile = File(...),
    x_shared_secret: str | None = Header(default=None),
    strategy: str = Form(default="auto"),
) -> dict:
    if not SECRET or not hmac.compare_digest(x_shared_secret or "", SECRET):
        raise HTTPException(401, "Unauthorized")
    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File too large")
    if not data:
        raise HTTPException(400, "Empty file")
    kind = sniff(data, file.filename or "")
    started = time.perf_counter()
    try:
        if kind == "pdf":
            questions, warnings, pages = parse_pdf(data)
        elif kind == "docx":
            questions, warnings, pages = parse_docx(data)
        elif kind == "txt":
            questions, warnings, pages = parse_plain_text(data)
        else:
            questions, warnings, pages = parse_table(data, "csv" if kind == "csv" else "xlsx")
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except HTTPException:
        raise
    except Exception as e:  # corrupt files raise assorted library errors
        log.exception("extraction failed")
        raise HTTPException(422, f"Could not read this {kind.upper()} file: {type(e).__name__}") from e
    if len(questions) > MAX_QUESTIONS:
        warnings.append(f"Only the first {MAX_QUESTIONS} questions were kept.")
        questions = questions[:MAX_QUESTIONS]
    strategy_used = {"pdf": "pdf-text", "docx": "docx-text", "txt": "txt-text", "csv": "csv-template", "xlsx": "xlsx-template"}[kind]
    if kind == "pdf" and any("OCR" in " ".join(q["issues"]) for q in questions):
        strategy_used = "pdf-ocr"
    return {
        "strategy": strategy_used,
        "totalPages": pages,
        "elapsedMs": int((time.perf_counter() - started) * 1000),
        "warnings": warnings,
        "questions": questions,
    }
