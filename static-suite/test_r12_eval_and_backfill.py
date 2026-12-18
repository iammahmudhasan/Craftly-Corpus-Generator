"""Tests for held-out evaluation panel planner and deterministic legacy archive backfill."""
from __future__ import annotations

import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from r12_attribution import CRAFTLY_ATTRIBUTION_REPLACEMENT
from r12_eval_panel import audit_eval_panel_zips, collect_train_families, plan_eval_panel_batch
from r12_grounding import validate_case_grounding_and_offsets
from r12_legacy_backfill import backfill_r12_archive_bytes
from test_r12_validator import _make_r12_zip_bytes


class R12EvalAndBackfillTests(unittest.TestCase):
    def test_eval_panel_planner_avoids_train_families_and_tracks_quotas(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp) / "train"
            edir = Path(tmp) / "eval"
            tdir.mkdir()
            edir.mkdir()
            (tdir / "train_001.zip").write_bytes(_make_r12_zip_bytes(batch_id="train_001"))

            train_fams = collect_train_families([tdir])["family_ids"]
            self.assertIn("fam-b001-stipend", train_fams)

            slots = plan_eval_panel_batch("research", [edir], blocked_families=train_fams, batch_size=25, seed="seed1")
            self.assertEqual(len(slots), 25)
            self.assertTrue(all(s["split"] == "evaluation" and s["skill"] == "research" for s in slots))
            self.assertEqual(len({s["language"] for s in slots}), 3)
            self.assertEqual(len({s["difficulty"] for s in slots}), 5)
            self.assertTrue(all(s["family_id"] not in train_fams for s in slots))

            # Write one evaluation archive and confirm audit detects exact counts and zero leaks
            eval_cases = []
            for s in slots[:10]:
                eval_cases.append({
                    "case_id": f"ev-{s['slot_index']:04d}",
                    "split": "evaluation",
                    "skill": s["skill"],
                    "language": s["language"],
                    "difficulty": s["difficulty"],
                    "family_id": s["family_id"],
                    "template_id": s["template_id"],
                })
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                zf.writestr("cases.jsonl", ("\n".join(json.dumps(c) for c in eval_cases) + "\n").encode("utf-8"))
            (edir / "eval_001.zip").write_bytes(buf.getvalue())

            audit = audit_eval_panel_zips([edir], train_families=train_fams)
            self.assertEqual(audit["total_eval_cases"], 10)
            self.assertEqual(audit["by_skill"]["research"]["have"], 10)
            self.assertEqual(audit["leaked_train_families"], [])

    def test_legacy_backfill_computes_offsets_receipts_and_honest_clearance_flags(self) -> None:
        old_cases = [{
            "case_id": "leg-1",
            "variant_of": None,
            "task": "reasoning.math",
            "language": "en",
            "difficulty": 2,
            "messages": [
                {"role": "user", "content": "What is 125 * 4 per exhibit e1?"},
                {"role": "assistant", "content": "Run Python calculation.", "tool_calls": [{"id": "p1", "name": "python.run", "arguments": {"code": "print(125 * 4)"}}]},
                {"role": "tool", "tool_call_id": "p1", "content": "500\n"},
                {"role": "assistant", "content": "Total is 500 [e1]."},
            ],
            "exhibits": [
                {"exhibit_id": "e1", "kind": "document", "path": "exhibits/leg-1/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "500",
            "check": {"type": "number", "value": 500},
            "citations": [{"claim": "Unit price 125 for 4 units", "exhibit_id": "e1", "quote": "Unit price is 125 for 4 units."}],
            "noise": [],
        }]
        ex_bytes = b"Summary: Unit price is 125 for 4 units. Draft tag."
        cases_bytes = (json.dumps(old_cases[0]) + "\n").encode("utf-8")
        sha = {
            "cases.jsonl": hashlib.sha256(cases_bytes).hexdigest(),
            "exhibits/leg-1/e1.txt": hashlib.sha256(ex_bytes).hexdigest(),
        }
        manifest = {
            "format_version": "r12.1-zip/1",
            "batch_id": "leg_b1",
            "created": "2026-12-11",
            "authors": ["author_old"],
            "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}],
            "licence": "craftly-team",
            "rights_status": "",
            "case_count": 1,
            "sha256": sha,
        }
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("manifest.json", json.dumps(manifest).encode("utf-8"))
            zf.writestr("cases.jsonl", cases_bytes)
            zf.writestr("exhibits/leg-1/e1.txt", ex_bytes)

        # Without review/rights clearance -> flags needs_human_clearance rather than fabricating
        res_partial = backfill_r12_archive_bytes(buf.getvalue())
        self.assertEqual(res_partial["status"], "partial_needs_clearance")
        self.assertTrue(res_partial["needs_human_clearance"])
        self.assertEqual(res_partial["python_mismatch_cases"], [])

        # With explicit human clearance passed -> cleanly upgraded and verifiable
        res_full = backfill_r12_archive_bytes(
            buf.getvalue(),
            human_reviewer="craftly-qa-01",
            review_date="2026-12-13",
            cleared_rights_status="cleared_original_work",
        )
        self.assertEqual(res_full["status"], "upgraded")
        with zipfile.ZipFile(io.BytesIO(res_full["upgraded_bytes"]), "r") as zf:
            up_manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
            self.assertEqual(up_manifest["tools_used"], [{"name": "gemini-2.5-pro", "purpose": "drafting"}])
            self.assertEqual(up_manifest["target_mix_tag"], "legacy_untagged")
            self.assertEqual(up_manifest["legacy_backfill"]["filled"], ["case.review", "case.tools_used", "rights_status", "target_mix_tag"])
            up_case = json.loads(zf.read("cases.jsonl").decode("utf-8").splitlines()[0])
            self.assertIn("execution_receipt", up_case["messages"][2])
            res_g = validate_case_grounding_and_offsets("leg-1", up_case, {"e1": ex_bytes.decode("utf-8")})
            self.assertTrue(res_g["has_grounding"])

        # CLI flags upgrade a directory of legacy zips into output-dir cleanly
        import tempfile
        from pathlib import Path
        from r12_legacy_backfill import main as backfill_main

        with tempfile.TemporaryDirectory() as tmp:
            in_dir = Path(tmp) / "in"
            out_dir = Path(tmp) / "out"
            in_dir.mkdir()
            (in_dir / "corpus-356.zip").write_bytes(buf.getvalue())
            rc = backfill_main([
                "--input-dir", str(in_dir),
                "--output-dir", str(out_dir),
                "--rights-status", "cleared_original_work",
                "--reviewer", "craftly-qa-01",
                "--review-date", "2026-12-13",
            ])
            self.assertEqual(rc, 0)
            out_zips = list(out_dir.glob("*.zip"))
            self.assertEqual(len(out_zips), 1)
            with zipfile.ZipFile(out_zips[0], "r") as zf:
                cli_manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
                self.assertEqual(cli_manifest["rights_status"], "cleared_original_work")


if __name__ == "__main__":
    unittest.main()
