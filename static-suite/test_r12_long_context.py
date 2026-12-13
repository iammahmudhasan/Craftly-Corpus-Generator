import hashlib
import io
import json
import unittest
import zipfile

from r12_long_context import build_multipage_dossier, estimate_tokens, scaffold_distractor_repo_files
import r12_validator as r12
from test_r12_validator import _make_base_10_cases


class R12LongContextTests(unittest.TestCase):
    def test_140_page_dossier_and_24_file_repo_validate_and_report_frontier_metrics(self) -> None:
        dossier = build_multipage_dossier(
            "Substation Protection & BESS Commissioning Code",
            total_pages=140,
            facts_by_page={118: ["Late Erratum 118-A: Thermal relay trip limit revised to 68 degC effective Dec 2026."]},
        )
        self.assertGreaterEqual(len(dossier), 90_000)
        self.assertGreaterEqual(estimate_tokens(dossier), 25_000)
        self.assertIn("| Ref Code |", dossier)
        self.assertIn("Operational Directive", dossier)
        self.assertIn("Policy Memo", dossier)
        self.assertIn("Excursion Watch", dossier)

        cases, exhibits, programs = _make_base_10_cases()
        # Case 2: 140-page long doc + 2 companion exhibits (3 total exhibits) with doc.read slice
        cid_doc = "b001-0003"
        del exhibits[f"exhibits/{cid_doc}/doc.txt"]
        exhibits[f"exhibits/{cid_doc}/manual.txt"] = dossier.encode("utf-8")
        exhibits[f"exhibits/{cid_doc}/memo_old.txt"] = b"Legacy 2023 limit was 75 degC before revision."
        exhibits[f"exhibits/{cid_doc}/addendum.txt"] = b"Confirming erratum on page 118 governs Zone B relays."

        page118_start = dossier.index("[Page 118]")
        page119_start = dossier.index("[Page 119]")
        page118_slice = dossier[page118_start:page119_start].strip()

        cases[2] = {
            "case_id": cid_doc,
            "variant_of": None,
            "task": "documents.read",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "What is the current thermal relay trip limit after the page 118 erratum?"},
                {
                    "role": "assistant",
                    "content": "Read page 118 of the 140-page substation manual to check the revised trip limit.",
                    "tool_calls": [{"id": "d1", "name": "doc.read", "arguments": {"exhibit_id": "m1", "pages": "118"}}],
                },
                {"role": "tool", "tool_call_id": "d1", "content": page118_slice},
                {"role": "assistant", "content": "Per the page 118 erratum, the trip limit is 68 degC [m1][a1]."},
            ],
            "exhibits": [
                {"exhibit_id": "m1", "kind": "document", "path": f"exhibits/{cid_doc}/manual.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "m2", "kind": "document", "path": f"exhibits/{cid_doc}/memo_old.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "a1", "kind": "document", "path": f"exhibits/{cid_doc}/addendum.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "68 degC",
            "check": {"type": "citations", "required": ["m1", "a1"], "contains": ["68 degC"]},
            "citations": [
                {"claim": "Revised limit is 68 degC", "exhibit_id": "m1", "quote": "Late Erratum 118-A: Thermal relay trip limit revised to 68 degC effective Dec 2026."},
                {"claim": "Page 118 erratum governs", "exhibit_id": "a1", "quote": "Confirming erratum on page 118 governs Zone B relays."},
            ],
            "noise": [
                {"exhibit_id": "m2", "quote": "Legacy 2023 limit was 75 degC", "relevant": False}
            ],
        }

        # Case 3: 24+ file repository under programs/b001-0004/
        cid_repo = "b001-0007"
        exhibits.pop(f"exhibits/{cid_repo}/doc.txt", None)
        exhibits.pop(f"exhibits/{cid_repo}/memo.txt", None)
        scaffold = scaffold_distractor_repo_files(18)
        self.assertGreaterEqual(len(scaffold), 20)
        self.assertFalse(any("module_01" in p for p in scaffold))
        for rel, body in scaffold.items():
            programs[f"programs/{cid_repo}/{rel}"] = body.encode("utf-8")
        cases[6] = {
            "case_id": cid_repo,
            "variant_of": None,
            "task": "code.write",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "Verify all module clamp helpers pass unit tests."},
                {"role": "assistant", "content": "Verified all 24 workspace files and test suites pass."},
            ],
            "exhibits": [],
            "answer": "OK",
            "check": {"type": "program_tests"},
            "citations": [],
            "noise": [],
        }

        files = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n").encode("utf-8"), **exhibits, **programs}
        sha = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
        manifest = {
            "format_version": "r12.1-zip/1",
            "batch_id": "long_ctx_test",
            "created": "2026-12-12",
            "authors": ["author_alpha"],
            "tools_used": [{"name": "gemini", "purpose": "editing"}],
            "licence": "craftly-team",
            "case_count": len(cases),
            "sha256": sha,
        }
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
            for k, v in sorted(files.items()):
                zf.writestr(k, v)
        raw_zip = buf.getvalue()
        self.assertLess(len(raw_zip), 5 * 1024 * 1024)

        res = r12.validate_r12_zip_bytes(raw_zip, require_course_correction=False)
        self.assertTrue(res["ok"], res["defects"])
        self.assertEqual(res["summary"]["frontier_32k_cases"], 1)
        self.assertEqual(res["summary"]["multi_exhibit_cases"], 1)
        self.assertGreaterEqual(res["summary"]["max_exhibit_chars"], 90_000)
        self.assertEqual(res["summary"]["multi_file_repo_cases"], 1)
        self.assertGreaterEqual(res["summary"]["max_repo_files"], 20)


if __name__ == "__main__":
    unittest.main()
