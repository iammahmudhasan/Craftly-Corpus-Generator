import io
import json
import pathlib
import tempfile
import unittest
import zipfile

import r12_batch_gate as gate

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
    def run_gate(self, cases, library=True, prior=None):
        b = gate.Batch(prior or set())
        with zipfile.ZipFile(io.BytesIO(_zip(cases, library))) as zf:
            b.add_archive("a.zip", zf)
        b.c["archives"] += 1
        return b, b.report()

    def test_clean_batch_is_ready(self):
        cases = [_case(f"c-{i:04d}") for i in range(60)]
        _, rep = self.run_gate(cases)
        self.assertTrue(rep["ready"], rep["hard_failures"])
        self.assertEqual(rep["measures"]["real_source_exhibits_pct"]["value"], 100.0)
        self.assertEqual(rep["measures"]["archives_without_library"]["value"], 0)

    def test_quotes_from_deliverable_binary_or_wrong_span_are_broken(self):
        cases = [_case(f"c-{i:04d}") for i in range(60)]
        cases[0]["passages"] = [{"exhibit_id": "d1", "quote": "x"}]
        cases[1]["passages"] = [{"exhibit_id": "e1", "quote": "The fee is 500 taka.", "char_start": 24, "char_end": 44}]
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
            zp.write_bytes(_zip([_case(f"c-{i:04d}") for i in range(60)]))
            code = gate.main([tmp, "--skip-validator", "--report", f"{tmp}/r.json", "--fixlist", f"{tmp}/fix", "--write-hashes", f"{tmp}/h.txt"])
            self.assertEqual(code, 0)
            self.assertTrue(pathlib.Path(tmp, "fix", "broken-citations.csv").exists())
            self.assertEqual(len(pathlib.Path(tmp, "h.txt").read_text().split()), 60)


if __name__ == "__main__":
    unittest.main()
