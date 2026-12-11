import hashlib
import io
import json
import unittest
import zipfile

from r12_entropy import normalize_open_seed_record, plan_dynamic_r12_batch, shannon_entropy
import r12_validator as r12
from test_r12_validator import _make_base_10_cases


class R12EntropyAndOpenSeedTests(unittest.TestCase):
    def test_dynamic_planner_varies_batch_sizes_and_task_signatures(self) -> None:
        plans = [plan_dynamic_r12_batch(seed=1000 + i) for i in range(12)]
        sizes = {p["case_count"] for p in plans}
        archetypes = {p["archetype"] for p in plans}
        self.assertGreaterEqual(len(sizes), 4, "Dynamic planner should vary case_count rather than fixed 20")
        self.assertGreaterEqual(len(archetypes), 3)
        self.assertTrue(all(12 <= p["case_count"] <= 34 for p in plans))

        voices = {slot["user_voice"] for p in plans for slot in p["shuffled_case_plan"]}
        sys_styles = {slot["system_style"] for p in plans for slot in p["shuffled_case_plan"]}
        self.assertGreaterEqual(len(voices), 4)
        self.assertGreaterEqual(len(sys_styles), 4)

    def test_open_seed_validation_and_validator_telemetry(self) -> None:
        seed = normalize_open_seed_record({
            "source_url": "https://commons.wikimedia.org/wiki/Data:Hydrology2026",
            "retrieved_at": "2026-12-10",
            "licence": "CC-BY-4.0",
            "text": "বেসিন-৪ নির্গমন হার ৩২০ কিউসেক।\n",
        })
        self.assertFalse(seed["invented"])
        self.assertEqual(seed["licence"], "CC-BY-4.0")

        with self.assertRaises(ValueError):
            normalize_open_seed_record({
                "source_url": "https://example.org/gsm8k",
                "retrieved_at": "2026-12-10",
                "licence": "MIT",
                "text": "Sample math question",
            })
        with self.assertRaises(ValueError):
            normalize_open_seed_record({
                "source_url": "https://example.org/blog",
                "retrieved_at": "2026-12-10",
                "licence": "all-rights-reserved",
                "text": "Copyrighted text",
            })

        # Confirm validators count open_license_cases & unique_system_prompts
        cases, exhibits, programs = _make_base_10_cases()
        cases[2]["messages"].insert(0, {"role": "system", "content": "You are a bilingual municipal hydrology auditor."})
        cases[2]["exhibits"] = [{
            "exhibit_id": "d1",
            "kind": "document",
            "path": exhibits and "exhibits/b001-0003/doc.txt",
            "source_url": "https://data.gov.bd.public-archive.org/circular",
            "retrieved_at": "2026-12-11",
            "licence": "gov-open-data",
            "first_visible_turn": 1,
            "invented": False,
        }]
        files = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n").encode("utf-8"), **exhibits, **programs}
        sha = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
        manifest = {
            "format_version": "r12.1-zip/1",
            "batch_id": "open_seed_01",
            "created": "2026-12-12",
            "authors": ["author_alpha"],
            "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "claude-sonnet", "purpose": "critic"}],
            "licence": "craftly-team",
            "case_count": len(cases),
            "sha256": sha,
        }
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
            for k, v in sorted(files.items()):
                zf.writestr(k, v)
        res = r12.validate_r12_zip_bytes(buf.getvalue())
        self.assertTrue(res["ok"], res["defects"])
        self.assertEqual(res["summary"]["open_license_cases"], 1)
        self.assertGreaterEqual(res["summary"]["unique_system_prompts"], 2)
        self.assertGreater(shannon_entropy({"a": 5, "b": 5}), 0.9)


if __name__ == "__main__":
    unittest.main()
