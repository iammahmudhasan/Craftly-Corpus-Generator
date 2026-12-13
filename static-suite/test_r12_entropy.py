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

    def test_standalone_prompt_gates_and_helpers(self) -> None:
        from pathlib import Path
        import re
        import sys
        import unicodedata

        repo_root = Path(__file__).resolve().parent.parent
        root_md = repo_root / "Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
        pub_md = repo_root / "public" / "Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
        raw_txt = root_md.read_text(encoding="utf-8")
        self.assertEqual(root_md.read_bytes(), pub_md.read_bytes(), "Root and public prompts must stay byte-identical")
        self.assertEqual(raw_txt, unicodedata.normalize("NFC", raw_txt), "Prompt must stay UTF-8 NFC")

        blocks = re.findall(r"```python\n(.*?)\n```", raw_txt, re.S)
        focus_src = next(b for b in blocks if "def choose_r12_focus" in b)
        gate_src = next(b for b in blocks if "def pre_zip_hard_gate" in b)
        pkg_src = next(b for b in blocks if "def build_long_dossier" in b and "def write_verified_corpus_zip" in b)

        # Simulate external session without static-suite on sys.path by blocking r12_* imports
        orig_modules = dict(sys.modules)
        ns: dict = {}
        try:
            sys.modules["r12_entropy"] = None  # type: ignore[assignment]
            sys.modules["r12_long_context"] = None  # type: ignore[assignment]
            exec(focus_src + "\n" + gate_src + "\n" + pkg_src, ns)
            counts = {ns["choose_r12_focus"]()["case_count"] for _ in range(10)}
            self.assertGreaterEqual(len(counts), 3)
            self.assertIn("open_license_focus", ns["choose_r12_focus"]())

            dossier = ns["build_long_dossier"]("Hydrology Audit", total_pages=140, facts_by_page={118: ["Revised threshold: 68 ms"]}, seed=7)
            self.assertGreaterEqual(len(dossier), 90_000)
            self.assertIn("[Page 140]", dossier)
            self.assertIn("| Ref Code |", dossier)
            self.assertIn("Policy Memo", dossier)
            self.assertIn("Excursion Watch", dossier)
            repo_map = ns["build_distractor_repo"](18)
            self.assertGreaterEqual(len(repo_map), 18)
            self.assertFalse(any("module_01" in p for p in repo_map))
        finally:
            sys.modules.clear()
            sys.modules.update(orig_modules)

        # Validate shallow multiturn, missing Bangla punctuation, and rubric must_not_contain rejection
        bad_multi = {
            "case_id": "m-0001", "variant_of": None, "task": "conversation.multiturn", "language": "en", "difficulty": 3,
            "messages": [
                {"role": "user", "content": "One?"}, {"role": "assistant", "content": "Ans 1."},
                {"role": "user", "content": "Two?"}, {"role": "assistant", "content": "Ans 2."},
                {"role": "tool", "tool_call_id": "x1", "content": "ok"},
                {"role": "assistant", "content": "Ans 3 [e1]."},
            ],
            "exhibits": [{"exhibit_id": "e1"}], "answer": "Ans 3", "check": {"type": "citations", "required": ["e1"]},
            "citations": [{"exhibit_id": "e1", "quote": "fact", "claim": "Ans 3"}],
        }
        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](bad_multi, {"e1": "fact"})

        bad_bn_punct = {
            "case_id": "b-0001", "variant_of": None, "task": "documents.read", "language": "bn", "difficulty": 2,
            "messages": [
                {"role": "user", "content": "বাজেট কত?"},
                {"role": "assistant", "content": "নথি অনুযায়ী অনুমোদিত বাজেট পঁয়তাল্লিশ লক্ষ টাকা নির্ধারণ করা হয়েছে [e1]"},
            ],
            "exhibits": [{"exhibit_id": "e1"}], "answer": "৪৫ লক্ষ", "check": {"type": "citations", "required": ["e1"]},
            "citations": [{"exhibit_id": "e1", "quote": "৪৫ লক্ষ", "claim": "৪৫ লক্ষ"}],
        }
        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](bad_bn_punct, {"e1": "৪৫ লক্ষ"})

        # Verify upload-killer traps are caught locally before zip creation
        for mutator in (
            lambda c: c.__setitem__("check", {"type": "contains"}),
            lambda c: c["messages"][-1].__setitem__("content", "সারসংক্ষেপ [e9] দেখা হয়েছে।"),
            lambda c: c.__setitem__("citations", []),
        ):
            bad_case = {
                "case_id": "trap-0001", "variant_of": None, "task": "documents.read", "language": "bn", "difficulty": 2,
                "messages": [
                    {"role": "user", "content": "মোট কত?"},
                    {"role": "assistant", "content": "নথিতে মোট ৪৫ লক্ষ লেখা আছে [e1]।"},
                ],
                "exhibits": [{"exhibit_id": "e1"}], "answer": "৪৫ লক্ষ",
                "check": {"type": "citations", "required": ["e1"]},
                "citations": [{"exhibit_id": "e1", "quote": "৪৫ লক্ষ", "claim": "৪৫ লক্ষ"}],
            }
            mutator(bad_case)
            with self.assertRaises(AssertionError):
                ns["pre_zip_hard_gate"](bad_case, {"e1": "মোট ৪৫ লক্ষ টাকা"})

        w2_focus = ns["choose_wave2_focus"]("wave2_bangla_3turn", case_count=20)
        self.assertEqual(w2_focus["target_mix_tag"], "wave2_bangla_3turn")
        self.assertEqual(w2_focus["case_count"], 20)
        self.assertEqual(sum(1 for s in w2_focus["shuffled_case_plan"] if s["language"] == "bn"), 20)
        self.assertGreaterEqual(sum(1 for s in w2_focus["shuffled_case_plan"] if s["approach"] == "clarify_first"), 4)
        self.assertGreaterEqual(sum(1 for s in w2_focus["shuffled_case_plan"] if s["requires_long_4096_positions"]), 7)
        for marker in ("322,471", "70,315", "wave2_bangla_3turn", "wave2_unfamiliar_tools", "human-authoring-workbench"):
            self.assertIn(marker, raw_txt)

        from r12_entropy import plan_wave2_batch
        w2_lib = plan_wave2_batch(seed=42, mode="wave2_bangla_3turn", case_count=20)
        self.assertEqual(w2_lib["target_floors"]["clarify_count"], 4)
        self.assertEqual(w2_lib["target_floors"]["long_4096_count"], 7)

        with self.assertRaises(AssertionError):
            ns["pre_zip_hard_gate"](
                {
                    "case_id": "pad-0001", "variant_of": None, "task": "documents.read", "language": "en", "difficulty": 2,
                    "messages": [{"role": "user", "content": "Read e1."}, {"role": "assistant", "content": "OK [e1]."}],
                    "exhibits": [{"exhibit_id": "e1"}], "answer": "OK",
                    "check": {"type": "citations", "required": ["e1"]},
                    "citations": [{"exhibit_id": "e1", "quote": "OK", "claim": "ok"}],
                },
                {"e1": "OK\nAdministrative appendix: filler text"},
            )


if __name__ == "__main__":
    unittest.main()
