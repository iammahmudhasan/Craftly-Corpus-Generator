import hashlib
import json
from pathlib import Path
import tempfile
import unittest

import r12_quality_manifest as qm
import r12_sft_export as exporter
from test_r12_validator import _make_base_10_cases, _make_r12_zip_bytes


def _page(export_id: str, items: list[dict]) -> dict:
    return {"export": {"id": export_id, "name": "run", "archive_count": 2}, "items": items}


class QualityManifestTests(unittest.TestCase):
    def test_decide_uses_review_then_unreviewed_weight(self) -> None:
        item = {"tier": "trusted", "unreviewed_weight": 1.0, "cases": [
            {"case_id": "a", "include": True, "weight": 0.9, "reason": "human_approved"},
            {"case_id": "b", "include": False, "weight": 0, "reason": "rejected"},
        ]}
        self.assertEqual(qm.QualityManifest.decide(item, "a"), qm.CaseDecision(True, 0.9, "human_approved"))
        self.assertEqual(qm.QualityManifest.decide(item, "b"), qm.CaseDecision(False, 0.0, "rejected"))
        self.assertEqual(qm.QualityManifest.decide(item, "c"), qm.CaseDecision(True, 1.0, "unreviewed_trusted"))
        self.assertEqual(qm.QualityManifest.decide({**item, "unreviewed_weight": 0}, "c").reason, "unreviewed_excluded")
        self.assertEqual(qm.QualityManifest.decide(None, "a"), qm.CaseDecision(False, 0.0, "not_in_export"))

    def test_merge_pages_dedupes_drops_urls_and_rejects_mixed_exports(self) -> None:
        p1 = _page("e1", [{"corpus_seq": 2, "sha256": "x", "download_url": "https://signed"}])
        p2 = _page("e1", [{"corpus_seq": 1, "sha256": "y"}, {"corpus_seq": 2, "sha256": "x"}])
        merged = qm.merge_pages([p1, p2])
        self.assertEqual([i["corpus_seq"] for i in merged["items"]], [1, 2])
        self.assertNotIn("download_url", merged["items"][1])
        with self.assertRaises(ValueError):
            qm.merge_pages([p1, _page("e2", [])])

    def test_sft_export_applies_manifest(self) -> None:
        cases, ex, prog = _make_base_10_cases()
        raw = _make_r12_zip_bytes(batch_id="good_1", cases=cases, exhibits=ex, programs=prog)
        other_cases, ex2, prog2 = _make_base_10_cases()
        other = _make_r12_zip_bytes(batch_id="other", cases=other_cases, exhibits=ex2, programs=prog2)
        ids = [c["case_id"] for c in cases]
        item = {
            "corpus_seq": 7, "sha256": hashlib.sha256(raw).hexdigest(), "format": "r12", "tier": "new",
            "unreviewed_weight": 0.6,
            "cases": [
                {"case_id": ids[0], "include": True, "weight": 0.9, "reason": "human_approved"},
                {"case_id": ids[1], "include": False, "weight": 0, "reason": "rejected"},
            ],
        }
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "zips").mkdir()
            (root / "zips" / "a.zip").write_bytes(raw)
            (root / "zips" / "b.zip").write_bytes(other)
            manifest = root / "manifest.json"
            manifest.write_text(json.dumps([_page("e1", [item])]), encoding="utf-8")
            summary = exporter.export_sft_dataset(
                root / "zips", root / "out", val_ratio=0.0, dedupe_threshold=1.0, quality_manifest=manifest,
            )
            self.assertEqual(summary["quality_export_id"], "e1")
            self.assertEqual(summary["archives_not_in_export"], ["b.zip"])
            self.assertEqual(summary["dropped_by_quality"], {"rejected": 1})
            rows = [json.loads(line) for line in (root / "out" / "train.jsonl").read_text(encoding="utf-8").splitlines()]
            by_id = {r["id"].split(":", 1)[1]: r for r in rows}
            self.assertNotIn(ids[1], by_id)
            self.assertEqual((by_id[ids[0]]["weight"], by_id[ids[0]]["quality"]), (0.9, "human_approved"))
            self.assertEqual((by_id[ids[2]]["weight"], by_id[ids[2]]["quality"]), (0.6, "unreviewed_new"))


if __name__ == "__main__":
    unittest.main()
