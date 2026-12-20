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
        from r12_entropy import _ARCHETYPE_MULTIPLIERS, _BASE_WEIGHTS

        self.assertAlmostEqual(sum(_BASE_WEIGHTS.values()), 1.0, places=6)
        self.assertLessEqual(_BASE_WEIGHTS["code.write"] + _BASE_WEIGHTS["code.debug"], 0.10)
        self.assertGreaterEqual(_BASE_WEIGHTS["reasoning.math"], 0.15)
        self.assertGreaterEqual(_BASE_WEIGHTS["discovery.search"], 0.15)
        self.assertIn("medical_clinical_research", _ARCHETYPE_MULTIPLIERS)
        self.assertIn("psychology_behavior_multiturn", _ARCHETYPE_MULTIPLIERS)
        self.assertIn("long_doc_research_heavy", _ARCHETYPE_MULTIPLIERS)

        plans = [plan_dynamic_r12_batch(seed=1000 + i) for i in range(18)]
        sizes = {p["case_count"] for p in plans}
        archetypes = {p["archetype"] for p in plans}
        self.assertGreaterEqual(len(sizes), 4, "Dynamic planner should vary case_count rather than fixed 20")
        self.assertGreaterEqual(len(archetypes), 3)
        self.assertTrue(all(12 <= p["case_count"] <= 34 for p in plans))

        voices = {slot["user_voice"] for p in plans for slot in p["shuffled_case_plan"]}
        sys_styles = {slot["system_style"] for p in plans for slot in p["shuffled_case_plan"]}
        self.assertGreaterEqual(len(voices), 4)
        self.assertGreaterEqual(len(sys_styles), 4)

        import math
        for p in [plan_dynamic_r12_batch(seed=2000 + i) for i in range(50)]:
            n = p["case_count"]
            tasks = [slot["task"] for slot in p["shuffled_case_plan"]]
            self.assertGreaterEqual(tasks.count("reasoning.math"), math.ceil(n * 0.15))
            self.assertGreaterEqual(tasks.count("discovery.search"), math.ceil(n * 0.15))
            self.assertLessEqual(tasks.count("code.write") + tasks.count("code.debug"), max(1, n // 10))
            self.assertGreaterEqual(tasks.count("documents.create"), 2)
            self.assertGreaterEqual(tasks.count("conversation.multiturn"), math.ceil(n * 0.25))
            self.assertGreaterEqual(tasks.count("abstain"), 1)
            self.assertTrue(any(slot["approach"] == "clarify_first" for slot in p["shuffled_case_plan"]))
            self.assertLess(len({slot["family_id"] for slot in p["shuffled_case_plan"]}), n)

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
        cases[6]["messages"].insert(0, {"role": "system", "content": "You are a bilingual municipal hydrology auditor."})
        cases[6]["exhibits"][0] = {
            "exhibit_id": "d1",
            "kind": "document",
            "path": exhibits and "exhibits/b001-0007/doc.txt",
            "source_url": "https://data.gov.bd.public-archive.org/circular",
            "retrieved_at": "2026-12-11",
            "licence": "gov-open-data",
            "first_visible_turn": 1,
            "invented": False,
        }
        files = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n").encode("utf-8"), **exhibits, **programs}
        sha = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
        manifest = {
            "format_version": "r12.1-zip/1",
            "batch_id": "open_seed_01",
            "created": "2026-12-12",
            "authors": ["author_alpha"],
            "tools_used": [{"name": "gemini-2.5-pro", "purpose": "drafting"}, {"name": "claude-sonnet", "purpose": "critic"}],
            "licence": "craftly-team",
            "rights_status": "cleared_original_and_open_seed",
            "target_mix_tag": "balanced_frontier",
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

    def test_prompt_copies_match_and_stay_nfc(self) -> None:
        from pathlib import Path
        import unicodedata

        repo_root = Path(__file__).resolve().parent.parent
        root_md = repo_root / "Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
        pub_md = repo_root / "public" / "Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
        raw_txt = root_md.read_text(encoding="utf-8")
        self.assertEqual(root_md.read_bytes(), pub_md.read_bytes(), "Root and public prompts must stay byte-identical")
        self.assertEqual(raw_txt, unicodedata.normalize("NFC", raw_txt), "Prompt must stay UTF-8 NFC")
        self.assertIn('"contract": "r12.5-intake/1"', raw_txt)


if __name__ == "__main__":
    unittest.main()
