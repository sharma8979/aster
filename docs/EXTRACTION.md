# Document extraction pipeline (Phase 5)

```
Admin uploads file ──► POST /api/admin/documents
                         │ validate (bytes sniffed, ≤25 MB) · sha-256 · store object · Document + Job rows · audit
                         ▼
                      BullMQ queue "document-processing" (Redis)
                         ▼
                      Worker (npm run worker)  ──► FastAPI extractor  POST /extract  (shared secret)
                         │  3 attempts, exponential backoff for transient errors; permanent errors fail at once
                         ▼
                      Job.resultJson = standard candidates (status EXTRACTED)
                         ▼
Admin reviews/edits ──► POST /api/admin/documents/:id/import  → Question rows (PENDING_REVIEW or APPROVED)
```

Nothing extracted is trusted: candidates live only in the job's `resultJson` until a human imports them, and the
import re-validates every question server-side. The parser **never guesses an answer** - a missing key is flagged.

## Supported inputs

| Type | Parser | Notes |
|---|---|---|
| CSV / XLSX | pandas (+openpyxl) | Columns: `question`, `option_a`…`option_f` (or `a`…`f`), `correct` (letter(s), option number or option text), optional `explanation`, `subject`, `topic`, `difficulty`, `marks`, `negative_marks`. Header names are matched loosely. |
| PDF (text) | PyMuPDF, pdfplumber fallback | Numbered questions `1.`/`Q1)`, options `(A)`/`A)`/`A.` inline or one per line, `Ans: B` / `Answer: A, C` inline or an "Answer Key" section; `Explanation:` captured. |
| PDF (scanned) | PaddleOCR (optional) | Build the extractor with `--build-arg WITH_OCR=true` (≈1 GB). Without it, scanned pages are reported, not silently dropped. OCR'd questions get an extra issue and lower confidence. |
| DOCX | python-docx | Same text layout rules as PDF. |
| TXT / MD | built in | Plain-text papers, same layout rules as PDF. The answer key may be a block (`Answer Key` then `1. B`) or one line (`Answers: 1-B, 2-C`). UTF-8 or Latin-1. |

**Answers never stay inside the options.** The correct answer is read and stored as the question's answer (used for marking) and removed from the option text. Recognised: an answer line (`Answer: B`, `Ans. (b)`, `Correct Answer: (B) Paris`, `Correct Answer: Paris`, `Answer Key: B`, and `Sol. Ans: (b) ...` where the rest becomes the explanation), an answer at the end of the last option line (`(D) Madrid  Ans: B`), an answer key at the end of the paper, and marks printed on the right option itself (a tick, `(correct)`, `[correct]`, `<--`, or a leading/trailing `*` that singles out some options). If a marked option disagrees with the stated answer, the stated answer wins and the question is flagged for review. Not detected: answers shown only by bold or colour.

**Where questions come from.** Questions are not typed into the question bank. An admin opens a test and presses *Import questions from a file*: the file is uploaded, read, reviewed in the same window and the kept questions are approved and added to the test (and saved) in one step. The same upload is available under *Documents* for building the bank in bulk. Questions already in the bank (exact text + options) are reused instead of duplicated, and still get added to the test.

Known limits: diagrams/images inside questions are not extracted; math written as `$...$` LaTeX is rendered with KaTeX in the exam and solutions (formulas embedded in a PDF arrive as whatever plain text the PDF holds); tables in PDFs are not
reconstructed. These cases surface as low confidence/issues in the review screen.

## Confidence & issues

Each candidate carries `confidence` (0-1) and `issues[]` (missing answer, <2 options, duplicate options, OCR, …).
The review screen pre-selects only clean questions; flagged ones must be inspected and ticked manually.

## Storage

`S3_*` set → any S3-compatible bucket (R2 needs `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`, `S3_REGION=auto`).
Unset → private local directory `STORAGE_DIR` (default `.storage/`, git-ignored, never served over HTTP). Production refuses
to start the pipeline without a bucket. Object keys are server-generated; the client's file name is stored only as display text.

## Running it locally

```powershell
docker compose up -d                       # postgres, redis, extractor
cd apps/web
npm run dev                                # terminal 1
npm run worker                             # terminal 2
```

`EXTRACTOR_SHARED_SECRET` must be identical in `apps/web/.env` and the extractor's environment (compose reads it from your shell or a root `.env`; if unset the extractor safely rejects every request). Python tests: `docker compose run --rm extractor python -m pytest -q tests`.
Pipeline smoke test: `node apps/web/scripts/smoke-docs.mjs` (dev server + worker + extractor running).