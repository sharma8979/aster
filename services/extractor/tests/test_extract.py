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


# ───────── accuracy / efficiency regression tests ─────────
def make_two_column_pdf(left: list[str], right: list[str]) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    for x, col in ((50, left), (320, right)):
        y = 780
        for ln in col:
            c.drawString(x, y, ln); y -= 16
    c.save()
    return buf.getvalue()


def test_two_column_pdf_keeps_reading_order():
    left = ["1. Largest planet?", "(A) Mars", "(B) Jupiter", "(C) Venus", "(D) Earth", "Ans: B",
            "2. Capital of Italy?", "(A) Rome", "(B) Paris", "(C) Oslo", "(D) Bern", "Ans: A"]
    right = ["3. 5 + 5 = ?", "(A) 9", "(B) 10", "(C) 11", "(D) 12", "Ans: B",
             "4. Colour of the sky?", "(A) Red", "(B) Green", "(C) Blue", "(D) Black", "Ans: C"]
    r = client.post("/extract", headers=H, files={"file": ("two.pdf", make_two_column_pdf(left, right), "application/pdf")})
    assert r.status_code == 200, r.text
    qs = r.json()["questions"]
    assert [q["number"] for q in qs] == ["1", "2", "3", "4"]
    assert [q["statement"] for q in qs] == ["Largest planet?", "Capital of Italy?", "5 + 5 = ?", "Colour of the sky?"]
    assert all(q["issues"] == [] for q in qs)


def test_running_headers_footers_and_page_numbers_are_removed():
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    n = 0
    for page in range(1, 5):
        c.drawString(50, 810, "Mock Test Series - Physics")
        for _ in range(2):
            n += 1
            c.drawString(50, 700 - 100 * (_ + 1), f"{n}. Question number {n}?")
            c.drawString(50, 684 - 100 * (_ + 1), "(A) one  (B) two  (C) three  (D) four")
            c.drawString(50, 668 - 100 * (_ + 1), "Ans: B")
        c.drawString(280, 30, f"Page {page} of 4")
        c.showPage()
    c.save()
    r = client.post("/extract", headers=H, files={"file": ("p.pdf", buf.getvalue(), "application/pdf")})
    qs = r.json()["questions"]
    assert len(qs) == 8
    blob = " ".join(o["text"] for q in qs for o in q["options"]) + " ".join(q["statement"] for q in qs)
    assert "Mock Test" not in blob and "Page " not in blob
    assert all(q["issues"] == [] for q in qs)


def test_numeric_options_and_digit_answers():
    text = "1. Pick the prime\n(1) 4 (2) 6 (3) 7 (4) 8\nAns: 3\n2. Sum of angles in a triangle\n(1) 90 (2) 180 (3) 270 (4) 360\nCorrect answer: (2)"
    qs, _ = parse_text([(1, text)])
    assert [o["isCorrect"] for o in qs[0]["options"]] == [False, False, True, False]
    assert [o["isCorrect"] for o in qs[1]["options"]] == [False, True, False, False]


def test_digit_answer_with_letter_options_is_flagged_not_guessed():
    qs, _ = parse_text([(1, "1. Pick\n(A) x (B) y (C) z\nAns: 2")])
    assert "Correct answer not found" in qs[0]["issues"]


def test_answer_phrasings_and_lowercase_options():
    text = "1. First\na) x b) y c) z\nCorrect answer: (b)\n2. Second\n(A) p (B) q\nAnswer is A\n3. Third\n(A) p (B) q (C) r\nAns: A and C"
    qs, _ = parse_text([(1, text)])
    assert [o["isCorrect"] for o in qs[0]["options"]] == [False, True, False]
    assert qs[1]["options"][0]["isCorrect"]
    assert qs[2]["type"] == "MULTI_MCQ" and [o["label"] for o in qs[2]["options"] if o["isCorrect"]] == ["A", "C"]


def test_lost_question_number_does_not_merge_the_rest():
    text = "1. One\n(A) a (B) b\nAns: A\n3. Three\n(A) a (B) b\nAns: B\n4. Four\n(A) a (B) b\nAns: A"
    qs, w = parse_text([(1, text)])
    assert [q["number"] for q in qs] == ["1", "3", "4"]
    assert any("gaps" in x for x in w)


def test_paper_not_starting_at_one_and_section_restart_with_positional_key():
    text = "\n".join([
        "Section A", "1. A1", "(A) a (B) b", "2. A2", "(A) a (B) b",
        "Section B", "1. B1", "(A) a (B) b", "2. B2", "(A) a (B) b",
        "Answer Key", "1 A", "2 B", "1 B", "2 A"])
    qs, _ = parse_text([(1, text)])
    assert [q["statement"] for q in qs] == ["A1", "A2", "B1", "B2"]
    assert [[o["isCorrect"] for o in q["options"]] for q in qs] == [[True, False], [False, True], [False, True], [True, False]]
    late, _ = parse_text([(1, "21. Starts late\n(A) a (B) b\nAns: B")])
    assert late[0]["number"] == "21" and late[0]["options"][1]["isCorrect"]


def test_docx_tables_and_auto_numbered_lists():
    import docx

    d = docx.Document()
    d.add_paragraph("What is 2 + 2?", style="List Number")
    d.add_paragraph("(A) 3  (B) 4  (C) 5  (D) 6")
    d.add_paragraph("Ans: B")
    d.add_paragraph("Largest ocean?", style="List Number")
    d.add_paragraph("(A) Atlantic (B) Pacific (C) Indian (D) Arctic")
    d.add_paragraph("Ans: B")
    t = d.add_table(rows=1, cols=3)
    t.rows[0].cells[0].text = "3. Capital of France?"
    t.rows[0].cells[1].text = "(A) Rome (B) Paris (C) Madrid (D) Berlin"
    t.rows[0].cells[2].text = "Ans: B"
    buf = io.BytesIO(); d.save(buf)
    r = client.post("/extract", headers=H, files={"file": ("q.docx", buf.getvalue(), "application/octet-stream")})
    assert r.status_code == 200, r.text
    qs = r.json()["questions"]
    assert [q["statement"] for q in qs] == ["What is 2 + 2?", "Largest ocean?", "Capital of France?"]
    assert all(q["options"][1]["isCorrect"] for q in qs)


def test_large_pdf_is_read_quickly():
    lines = []
    for i in range(1, 301):
        lines += [f"{i}. Question text number {i}?", "(A) one  (B) two  (C) three  (D) four", "Ans: C"]
    pdf = make_pdf(lines)
    r = client.post("/extract", headers=H, files={"file": ("big.pdf", pdf, "application/pdf")})
    body = r.json()
    assert len(body["questions"]) == 300 and body["totalPages"] >= 15
    assert body["elapsedMs"] < 15000
    assert all(q["options"][2]["isCorrect"] for q in body["questions"])


def test_plain_text_file_is_extracted():
    text = "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\n\n2. 2 + 2 = ?\n(A) 3\n(B) 4\n(C) 5\n(D) 6\n\nAnswers: 1-B, 2-B\n"
    r = client.post("/extract", headers=H, files={"file": ("paper.txt", text.encode(), "text/plain")})
    assert r.status_code == 200
    body = r.json()
    assert body["strategy"] == "txt-text"
    assert len(body["questions"]) == 2
    assert [o["isCorrect"] for o in body["questions"][0]["options"]] == [False, True, False, False]


def test_markdown_and_latin1_text_work_and_binary_text_is_refused():
    md = "1. Largest planet?\nA) Mars\nB) Jupiter\nC) Venus\nD) Earth\nAnswer: B\n"
    assert client.post("/extract", headers=H, files={"file": ("p.md", md.encode("latin-1"), "text/markdown")}).json()["questions"][0]["options"][1]["isCorrect"] is True
    bad = client.post("/extract", headers=H, files={"file": ("x.txt", b"ab\x00cd" * 10, "text/plain")})
    assert bad.status_code == 415


import pytest  # noqa: E402

_OPTS = "(A) Berlin\n(B) Paris{b}\n(C) Rome\n(D) Madrid{d}\n"


@pytest.mark.parametrize(
    "text",
    [
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nAnswer: B\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nAns. (b)\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid  Ans: B\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nCorrect Answer: (B) Paris\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nCorrect Answer: Paris\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nAnswer Key: B\n",
        "1. Capital of France?\nA. Berlin\nB. Paris\nC. Rome\nD. Madrid\nCorrect Answer: B. Paris\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nSol. Ans: (b) Paris is the capital\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris ✓\n(C) Rome\n(D) Madrid\n",
        "1. Capital of France?\n(A) Berlin\n(B) ✔ Paris\n(C) Rome\n(D) Madrid\n",
        "1. Capital of France?\n(A) Berlin\n(B) *Paris\n(C) Rome\n(D) Madrid\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris *\n(C) Rome\n(D) Madrid\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris (correct)\n(C) Rome\n(D) Madrid\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris [Correct]\n(C) Rome\n(D) Madrid\n",
        "1. Capital of France?\n(A) Berlin\n(B) Paris <--\n(C) Rome\n(D) Madrid\n",
    ],
)
def test_answer_never_stays_inside_the_options(text):
    qs, _ = parse_text([(1, text)])
    q = qs[0]
    assert [o["text"] for o in q["options"]] == ["Berlin", "Paris", "Rome", "Madrid"]
    assert [o["label"] for o in q["options"] if o["isCorrect"]] == ["B"]
    assert q["issues"] == []


def test_explanation_after_answer_line_is_kept_separately():
    qs, _ = parse_text([(1, "1. Capital of France?\n(A) Berlin\n(B) Paris\n(C) Rome\n(D) Madrid\nSol. Ans: (b) Paris is the capital\n")])
    assert qs[0]["explanation"] == "Paris is the capital"


def test_marks_are_ignored_when_they_do_not_single_an_option_out():
    qs, _ = parse_text([(1, "1. Pick one?\n(A) one*\n(B) two*\n(C) three*\n(D) four*\nAnswer: C\n")])
    assert [o["isCorrect"] for o in qs[0]["options"]] == [False, False, True, False]
    assert qs[0]["options"][0]["text"] == "one*"


def test_a_sentence_starting_with_answer_is_not_taken_for_a_key():
    qs, _ = parse_text([(1, "1. Read the passage.\nAnswer: A cat sat on the mat. Which animal is it?\n(A) Dog\n(B) Cat\n(C) Cow\n(D) Hen\nAnswer: B\n")])
    assert "A cat sat" in qs[0]["statement"]
    assert [o["label"] for o in qs[0]["options"] if o["isCorrect"]] == ["B"]


def test_a_marked_option_that_disagrees_with_the_stated_answer_is_flagged():
    qs, _ = parse_text([(1, "1. Capital of France?\n(A) Berlin\n(B) Paris ✓\n(C) Rome\n(D) Madrid\nAnswer: C\n")])
    q = qs[0]
    assert [o["label"] for o in q["options"] if o["isCorrect"]] == ["C"]
    assert any("differs" in i for i in q["issues"])
    assert q["options"][1]["text"] == "Paris"


def test_pdf_with_ticks_and_answer_lines_end_to_end():
    pdf = make_pdf(["1. Capital of France?", "(A) Berlin", "(B) Paris  \u2713", "(C) Rome", "(D) Madrid", "", "2. 2 + 2 = ?", "(A) 3", "(B) 4", "(C) 5", "(D) 6", "Correct Answer: (B) 4"])
    body = client.post("/extract", headers=H, files={"file": ("p.pdf", pdf, "application/pdf")}).json()
    texts = [[o["text"] for o in q["options"]] for q in body["questions"]]
    assert all("\u2713" not in t and "Answer" not in t for opts in texts for t in opts)
    assert [[o["isCorrect"] for o in q["options"]] for q in body["questions"]][1] == [False, True, False, False]


def test_why_correct_layout_keeps_options_clean():
    text = (
        "PART A: DIGITAL ELECTRONICS\nNumber Systems & Codes (Q1-10)\n"
        "Q1. The binary equivalent of 156 is:\nA)  10011100\nB)  10011010\nC)  10101100\nD)  11001100\n"
        "Correct Answer: A\nWhy A is correct: 156 = 128 + 16 + 8 + 4.\nSetting those bits gives 1001 1100.\n"
        "Why others are incorrect:\nB)  10011010 = 154.\nC)  10101100 = 172.\nD)  11001100 = 204.\n"
        "Boolean Algebra, Logic Gates & K-Maps (Q11-24)\n"
        "Q2. Which gate is universal?\nA)  NAND\nB)  XOR\nC)  AND\nD)  OR\n"
        "Why A is correct: NAND alone can build any gate.\nWhy others are incorrect:\nB)  XOR cannot.\nC)  AND cannot.\nD)  OR cannot.\n"
    )
    qs, _ = parse_text([(1, text)])
    assert len(qs) == 2
    assert [o["text"] for o in qs[0]["options"]] == ["10011100", "10011010", "10101100", "11001100"]
    assert [o["isCorrect"] for o in qs[0]["options"]] == [True, False, False, False]
    assert qs[0]["explanation"].startswith("Why A is correct: 156")
    assert "Boolean Algebra" not in qs[0]["explanation"]
    # no "Correct Answer" line: the answer comes from "Why A is correct"
    assert [o["text"] for o in qs[1]["options"]] == ["NAND", "XOR", "AND", "OR"]
    assert [o["isCorrect"] for o in qs[1]["options"]] == [True, False, False, False]


def test_answer_with_dash_explanation_that_wraps_onto_the_next_line():
    text = "Q1. Which is system software?\nA) Web browser\nB) Media player\nC) MS Word\nD) Operating system\nAnswer: D - System software manages hardware and runs\napplications.\nQ2. The CPU is the:\nA) Storage\nB) Power unit\nC) Display\nD) Brain\nAnswer: D - It executes instructions.\n"
    qs, _ = parse_text([(1, text)])
    assert [o["text"] for o in qs[0]["options"]] == ["Web browser", "Media player", "MS Word", "Operating system"]
    assert qs[0]["options"][3]["isCorrect"] is True
    assert qs[0]["explanation"] == "System software manages hardware and runs applications."


def test_contents_ranges_and_numbered_intro_lists_are_not_questions():
    text = (
        "Section\nQuestions\nNumber Systems\nQ1 - Q10\nLogic Gates\nQ11 - Q24\n"
        "1. Exam pattern (as reported)\nItem Details\n2. Syllabus themes\nDigital forensics, hashing\n"
        + "".join(f"Q{n}. Question number {n}?\nA) one\nB) two\nC) three\nD) four\nAnswer: B\n" for n in range(1, 7))
    )
    qs, _ = parse_text([(1, text)])
    assert [q["number"] for q in qs] == ["1", "2", "3", "4", "5", "6"]
    assert qs[0]["statement"] == "Question number 1?"


def test_options_that_differ_only_in_case_are_not_duplicates():
    qs, _ = parse_text([(1, "Q1. Paste below in vi?\nA) ddp\nB) yyp\nC) ddP\nD) xp\nAnswer: C\n")])
    assert qs[0]["issues"] == []
