import io
import os

os.environ["EXTRACTOR_SHARED_SECRET"] = "test-secret"

from fastapi.testclient import TestClient  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.pdfgen import canvas  # noqa: E402

from app.main import app  # noqa: E402
from app.textparse import parse_text  # noqa: E402

client = TestClient(app)
H = {"X-Shared-Secret": "test-secret"}


def make_pdf(lines: list[str]) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    y = 800
    for ln in lines:
        if y < 60:
            c.showPage(); y = 800
        c.drawString(50, y, ln); y -= 16
    c.save()
    return buf.getvalue()


PAPER = [
    "1. What is 12 x 12?",
    "(A) 124  (B) 144  (C) 164  (D) 112",
    "Ans: B",
    "2. Which of the following are prime numbers?",
    "A) 2",
    "B) 9",
    "C) 11",
    "D) 15",
    "Answer: A, C",
    "Explanation: 9 = 3x3 and 15 = 3x5",
    "3. The capital of France is",
    "(A) Rome (B) Paris (C) Madrid (D) Berlin",
    "Answer Key",
    "1 B",
    "2 A,C",
    "3 B",
]


def test_text_parser_inline_answers_and_multi():
    qs, w = parse_text([(1, "\n".join(PAPER[:10]))])
    assert [q["number"] for q in qs] == ["1", "2"]
    q1, q2 = qs
    assert [o["text"] for o in q1["options"]] == ["124", "144", "164", "112"]
    assert [o["isCorrect"] for o in q1["options"]] == [False, True, False, False]
    assert q1["type"] == "SINGLE_MCQ" and q1["issues"] == []
    assert q2["type"] == "MULTI_MCQ" and [o["label"] for o in q2["options"] if o["isCorrect"]] == ["A", "C"]
    assert q2["explanation"].startswith("9 = 3x3")


def test_answer_key_section_is_used_and_removed_from_questions():
    qs, _ = parse_text([(1, "\n".join(
        ["1. Capital of France?", "(A) Rome (B) Paris (C) Madrid (D) Berlin", "2. 2+2 =", "A. 3", "B. 4", "C. 5", "Answer Key", "1 B", "2 B"]))])
    assert len(qs) == 2
    assert qs[0]["options"][1]["isCorrect"] and qs[1]["options"][1]["isCorrect"]
    assert "Answer Key" not in qs[1]["options"][-1]["text"]


def test_missing_answer_is_flagged_never_guessed():
    qs, _ = parse_text([(1, "1. Pick one\n(A) x (B) y")])
    assert qs[0]["issues"] and "Correct answer not found" in qs[0]["issues"]
    assert not any(o["isCorrect"] for o in qs[0]["options"])
    assert qs[0]["confidence"] < 0.7


def test_nothing_recognised_gives_warning():
    qs, w = parse_text([(1, "just a paragraph of prose")])
    assert qs == [] and w


def test_pdf_end_to_end():
    r = client.post("/extract", headers=H, files={"file": ("paper.pdf", make_pdf(PAPER), "application/pdf")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["strategy"] == "pdf-text" and body["totalPages"] == 1
    assert len(body["questions"]) == 3
    assert body["questions"][0]["options"][1]["isCorrect"]
    assert body["questions"][2]["options"][1]["text"] == "Paris"


def test_csv_template():
    csv = (
        "Question,Option A,Option B,Option C,Option D,Correct,Explanation,Subject,Topic,Difficulty,Marks,Negative Marks\n"
        "What is 2+2?,3,4,5,6,B,Basic addition,Maths,Arithmetic,easy,2,0.5\n"
        "Pick primes,2,4,5,6,\"A,C\",,Maths,Primes,hard,4,1\n"
        "No answer given,x,y,,,,,,,,,\n"
        ",,,,,,,,,,,\n"
    )
    r = client.post("/extract", headers=H, files={"file": ("q.csv", csv.encode(), "text/csv")})
    assert r.status_code == 200, r.text
    qs = r.json()["questions"]
    assert len(qs) == 3  # blank row skipped
    assert qs[0]["options"][1]["isCorrect"] and qs[0]["difficulty"] == "EASY" and qs[0]["marks"] == 2 and qs[0]["negativeMarks"] == 0.5
    assert qs[1]["type"] == "MULTI_MCQ"
    assert "Correct answer not found" in qs[2]["issues"]


def test_csv_missing_columns_is_422():
    r = client.post("/extract", headers=H, files={"file": ("q.csv", b"foo,bar\n1,2\n", "text/csv")})
    assert r.status_code == 422 and "required columns" in r.json()["detail"]


def test_xlsx_template():
    import pandas as pd

    buf = io.BytesIO()
    pd.DataFrame({"question": ["Largest planet?"], "a": ["Mars"], "b": ["Jupiter"], "c": ["Venus"], "d": ["Earth"], "answer": ["Jupiter"]}).to_excel(buf, index=False)
    r = client.post("/extract", headers=H, files={"file": ("q.xlsx", buf.getvalue(), "application/octet-stream")})
    assert r.status_code == 200, r.text
    assert r.json()["questions"][0]["options"][1]["isCorrect"]  # answer given as option text


def test_auth_required():
    f = {"file": ("q.csv", b"question,a,b,correct\nx,1,2,A\n", "text/csv")}
    assert client.post("/extract", files=f).status_code == 401
    assert client.post("/extract", headers={"X-Shared-Secret": "nope"}, files=f).status_code == 401


def test_rejects_unknown_and_corrupt_files():
    assert client.post("/extract", headers=H, files={"file": ("a.exe", b"MZ\x90\x00", "application/octet-stream")}).status_code == 415
    r = client.post("/extract", headers=H, files={"file": ("a.pdf", b"%PDF-1.4 garbage", "application/pdf")})
    assert r.status_code == 422
    assert client.post("/extract", headers=H, files={"file": ("e.csv", b"", "text/csv")}).status_code == 400
