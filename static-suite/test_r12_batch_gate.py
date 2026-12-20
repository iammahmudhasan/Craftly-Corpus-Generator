import io
import json
import pathlib
import tempfile
import unittest
import zipfile

import csv
import importlib.util

import r12_batch_gate as gate
import r12_review_sheet as sheet

def _word(n):
    return "".join(chr(97 + (n // 26 ** k) % 26) for k in range(3))


TEXT = "Line one of the source.\nThe fee is 450 taka.\n"


def _case(cid, **over):
    case = {
        "case_id": cid, "task": "research.web", "language": "en", "script": "latin", "template_id": f"tpl-{cid}",
        "split": "train", "review": {"verdict": "approved"},
        "messages": [
            {"role": "user", "content": f"{_word(int(cid[-4:]))} question about the fee?"},
            {"role": "assistant", "content": "", "tool_calls": [{"id": "t1", "name": "doc.read", "arguments": {"exhibit_id": "e1"}}]},
            {"role": "tool", "tool_call_id": "t1", "content": "The fee is 450 taka."},
            {"role": "assistant", "content": "The fee is 450 taka [e1]."},
        ],
        "exhibits": [
            {"exhibit_id": "e1", "path": f"exhibits/{cid}/e1.txt", "invented": False, "source_url": "https://en.wikipedia.org/wiki/Fee", "retrieved_at": "2026-12-20", "licence": "CC BY-SA 4.0"},
            {"exhibit_id": "d1", "path": f"exhibits/{cid}/out.pdf", "role": "deliverable"},
        ],
        "passages": [{"exhibit_id": "e1", "quote": "The fee is 450 taka.", "char_start": 24, "char_end": 44}],
    }
    case.update(over)
    return case


def _refusal(cid):
    """A refusal that searched first: the search found nothing relevant."""
    return _case(
        cid, task="abstain", refusal_kind="entity_missing", passages=[],
        messages=[
            {"role": "user", "content": f"{_word(int(cid[-4:]))} who signed the order?"},
            {"role": "assistant", "content": "", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"q": "order signatory"}}]},
            {"role": "tool", "tool_call_id": "s1", "content": "No results."},
            {"role": "assistant", "content": "The source does not say who signed it [e1]."},
        ],
    )


def _batch(n=60, refusals=9):
    return [_refusal(f"c-{i:04d}") if i < refusals else _case(f"c-{i:04d}") for i in range(n)]


def _fill_sheet(path, rows, finding="clean"):
    with open(path, newline="", encoding="utf-8") as fh:
        data = list(csv.DictReader(fh))
    for i, r in enumerate(data):
        r.update(reader_1="Rahim", reader_2="Karim", finding=finding if i < rows else "clean")
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=sheet.SHEET_FIELDS)
        w.writeheader()
        w.writerows(data)


def _zip(cases, library=True):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", "{}")
        zf.writestr("cases.jsonl", "\n".join(json.dumps(c) for c in cases) + "\n")
        for c in cases:
            zf.writestr(f"exhibits/{c['case_id']}/e1.txt", TEXT)
            zf.writestr(f"exhibits/{c['case_id']}/out.pdf", b"%PDF-1.4")
        if library:
            zf.writestr("library/glossary.txt", "shared")
    return buf.getvalue()


class BatchGateTests(unittest.TestCase):
    def run_gate(self, cases, library=True, prior=None, reviewed=True):
        b = gate.Batch(prior or set())
        with zipfile.ZipFile(io.BytesIO(_zip(cases, library))) as zf:
            b.add_archive("a.zip", zf)
        b.c["archives"] += 1
        if reviewed:
            b.review = {"rows": 60, "expected_rows": 60, "defect_pct": 0.0, "readers": ["A", "B"], "problems": [], "pass": True}
        return b, b.report()

    def test_clean_batch_is_ready(self):
        _, rep = self.run_gate(_batch())
        self.assertTrue(rep["ready"], rep["hard_failures"])
        self.assertEqual(rep["measures"]["declined_after_search_pct"]["value"], 15.0)
        _, unreviewed = self.run_gate(_batch(), reviewed=False)
        self.assertEqual(unreviewed["hard_failures"], ["human_review_sheet"])
        self.assertEqual(rep["measures"]["real_source_exhibits_pct"]["value"], 100.0)
        self.assertEqual(rep["measures"]["archives_without_library"]["value"], 0)

    def test_quotes_from_deliverable_binary_or_wrong_span_are_broken(self):
        cases = _batch()
        cases[20]["passages"] = [{"exhibit_id": "d1", "quote": "x"}]
        cases[21]["passages"] = [{"exhibit_id": "e1", "quote": "The fee is 500 taka.", "char_start": 24, "char_end": 44}]
        b, rep = self.run_gate(cases)
        self.assertFalse(rep["ready"])
        self.assertIn("quotes_absent_pct", rep["hard_failures"])
        self.assertIn("broken_cases_marked_approved", rep["hard_failures"])
        reasons = [r["reason"] for r in b.rows["broken-citations"]]
        self.assertTrue(any("deliverable" in r for r in reasons))
        self.assertTrue(any("differs from the quote" in r for r in reasons))

    def test_template_share_repeats_refusals_and_library(self):
        cases = [_case(f"c-{i:04d}", template_id="tpl-same" if i < 5 else f"tpl-{i}") for i in range(60)]
        cases[10] = _case("c-0010", task="abstain")  # reads the document but never searches
        b, rep = self.run_gate(cases, library=False, prior=set())
        self.assertIn("largest_template_pct", rep["hard_failures"])
        self.assertEqual(rep["measures"]["refusals_searched_pct"]["value"], 0.0)
        self.assertEqual(len(b.rows["refusals-without-search"]), 1)
        self.assertEqual(rep["measures"]["archives_without_library"]["value"], 1)
        prior = set(b.case_hashes[:2])
        _, rep2 = self.run_gate(cases, prior=prior)
        self.assertEqual(rep2["measures"]["repeats"]["value"], 2)

    def test_cli_writes_report_and_fixlist(self):
        with tempfile.TemporaryDirectory() as tmp:
            zp = pathlib.Path(tmp, "batch.zip")
            zp.write_bytes(_zip(_batch()))
            common = ["--skip-validator", "--report", f"{tmp}/r.json"]
            self.assertEqual(gate.main([str(zp), *common, "--review-sample", f"{tmp}/review"]), 1)  # no sheet yet
            sheet_path = pathlib.Path(tmp, "review", "review-sheet.csv")
            self.assertTrue(pathlib.Path(tmp, "review", "sources").is_dir())
            self.assertTrue(pathlib.Path(tmp, "review", "reading.csv").is_file())
            _fill_sheet(sheet_path, 0)
            code = gate.main([str(zp), *common, "--fixlist", f"{tmp}/fix", "--write-hashes", f"{tmp}/h.txt", "--review-sheet", str(sheet_path)])
            self.assertEqual(code, 0)
            self.assertTrue(pathlib.Path(tmp, "fix", "broken-citations.csv").exists())
            self.assertTrue(pathlib.Path(tmp, "fix", "overused-pages.csv").exists())
            self.assertEqual(len(pathlib.Path(tmp, "h.txt").read_text().split()), 60)
            _fill_sheet(sheet_path, 5, finding="quote_wrong")  # 5 of 60 is over 3%
            self.assertEqual(gate.main([str(zp), *common, "--review-sheet", str(sheet_path)]), 1)
            spec = importlib.util.spec_from_file_location("gff", pathlib.Path(gate.__file__).with_name("gate-for-folder.py"))
            gff = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(gff)
            _fill_sheet(sheet_path, 0)
            self.assertEqual(gff.main(["0", "99999999", f"{tmp}/r2.json", "--skip-validator", "--review-sheet", str(sheet_path), tmp]), 0)
            numbered = pathlib.Path(tmp, "numbered")
            numbered.mkdir()
            (numbered / "corpus_000005.zip").write_bytes(zp.read_bytes())
            self.assertEqual(gff.main(["1", "2", f"{tmp}/r3.json", str(numbered)]), 2)  # nothing numbered 1-2

    def test_pages_sealed_and_hygiene(self):
        cases = _batch()
        cases[30]["split"] = "sealed"  # same page and a training-like template family
        cases[30]["answer"] = "450 taka"
        cases[31]["messages"][0]["content"] = "a\u200bb question?"
        b, rep = self.run_gate(cases)
        self.assertIn("sealed_overlap_with_training", rep["hard_failures"])
        self.assertIn("text_hygiene_cases", rep["hard_failures"])
        self.assertEqual(rep["measures"]["pages_over_3_cases"]["value"], 1)
        self.assertTrue(any("shares a page" in r["problem"] for r in b.pages.rows["sealed-problems"]))

    def test_review_sample_is_blind_and_balanced(self):
        entries = [{"hash": f"{i:064x}", "archive": "a.zip", "case_id": f"c{i}", "group": "bn" if i % 2 else "other"} for i in range(500)]
        drawn = sheet.draw(entries)
        self.assertEqual(len(drawn), 200)
        self.assertEqual(sum(1 for e in drawn if e["group"] == "bn"), 100)
        self.assertEqual([e["case_id"] for e in drawn], [e["case_id"] for e in sheet.draw(list(reversed(entries)))])
        self.assertEqual(len(sheet.draw(entries[:150])), 150)  # a batch under 200 is read whole
        self.assertEqual(sheet.SHEET_FIELDS, ["case_id", "reader_1", "reader_2", "finding"])  # intake_check RS1
        self.assertNotIn("contributor", sheet.READING_FIELDS)
        self.assertEqual(sheet.group_of({"script": "mixed", "language": "bn"}), "other")
        self.assertEqual(sheet.group_of({"script": "bn"}), "bn")


if __name__ == "__main__":
    unittest.main()
