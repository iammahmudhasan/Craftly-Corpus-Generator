import json
from pathlib import Path
import tempfile
import unittest

import r12_corpus_audit as audit
import r12_sft_export as exporter
from test_r12_validator import _make_base_10_cases, _make_r12_zip_bytes


class R12PipelineTests(unittest.TestCase):
    def test_cross_batch_semantic_audit_catches_number_swapped_clones(self) -> None:
        cases_a, ex_a, prog_a = _make_base_10_cases()
        cases_b, ex_b, prog_b = _make_base_10_cases()
        # Swap numbers/word slightly in one case without linking variant_of (simulated template clone)
        cases_b[0]["messages"][1]["content"] = "What was the total stipend paid in April, per the register?"
        cases_b[0]["answer"] = "18,500"
        # Turn another case into a legitimate linked variant_of inside zip A
        cases_a[1]["variant_of"] = cases_a[0]["case_id"]

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "batch_a.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_a", cases=cases_a, exhibits=ex_a, programs=prog_a))
            (root / "batch_b.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_b", cases=cases_b, exhibits=ex_b, programs=prog_b))
            rep = audit.audit_r12_directory(root, sim_threshold=0.78)
            self.assertEqual(rep["total_zips"], 2)
            self.assertEqual(rep["total_cases"], 20)
            self.assertGreaterEqual(rep["near_duplicate_count"], 1)
            self.assertGreater(rep["mix_percentages"]["variant_of_pct"], 0.0)
            self.assertIn("tool_reasoning", rep)
            self.assertGreater(rep["tool_reasoning"]["total_tool_turns"], 0)

    def test_sft_export_mixes_80_15_5_and_keeps_variant_groups_together(self) -> None:
        cases_a, ex_a, prog_a = _make_base_10_cases()
        cases_a[1]["variant_of"] = cases_a[0]["case_id"]
        topics = [
            "বেতন রেজিস্টার অনুযায়ী বকেয়া মজুদ কত?",
            "বিদ্যুৎ বিল সাবস্টেশন গুদামে মজুদ কত?",
            "পানির পাম্প মেরামত অংশের মজুদ কত?",
            "গ্রন্থাগার তাক তালিকাভুক্ত বই মজুদ কত?",
            "সড়ক সংস্কার সামগ্রী ডিপো মজুদ কত?",
            "সোলার প্যানেল ইনভার্টার গুদাম মজুদ কত?",
            "কেন্দ্রীয় ওষুধাগার জরুরি মজুদ কত?",
            "বন্দর টার্মিনাল সিলিন্ডার মজুদ কত?",
        ]
        for idx, topic in enumerate(topics, start=2):
            cases_a[idx]["messages"][0]["content"] = topic

        # Build a second valid zip where 1 case is an unlinked number-swapped near-dup of cases_a[0]
        cases_b, ex_b, prog_b = _make_base_10_cases()
        b_topics = [
            "খাদ্যশস্য গুদাম বার্ষিক অডিটে মজুদ কত?",
            "বন্যা আশ্রয়কেন্দ্র ত্রিপল মজুদ কত?",
            "পৌর হাসপাতাল অক্সিজেন সিলিন্ডার মজুদ কত?",
            "কৃষি বীজ ভান্ডার ধান বীজ মজুদ কত?",
            "ফায়ার স্টেশন হোস পাইপ মজুদ কত?",
            "স্কুল ল্যাব অণুবীক্ষণ যন্ত্র মজুদ কত?",
            "রেলওয়ে ওয়ার্কশপ ব্রেক প্যাড মজুদ কত?",
            "ডাকঘর সিলমোহর প্যাকেট মজুদ কত?",
        ]
        for idx, topic in enumerate(b_topics, start=2):
            cases_b[idx]["messages"][0]["content"] = topic
        # Leave cases_b[0] identical to cases_a[0] user text (only case_id/batch differ) so dedup drops 1 clone
        cases_b[1]["variant_of"] = None

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            zips_dir = root / "zips"
            zips_dir.mkdir()
            cases_a[0]["messages"][2]["reasoning_content"] = "Check March stipend register page 1 first."
            (zips_dir / "good_1.zip").write_bytes(_make_r12_zip_bytes(batch_id="good_1", cases=cases_a, exhibits=ex_a, programs=prog_a))
            (zips_dir / "good_2.zip").write_bytes(_make_r12_zip_bytes(batch_id="good_2", cases=cases_b, exhibits=ex_b, programs=prog_b))
            # Bad zip should be skipped when validate_archives=True
            (zips_dir / "bad.zip").write_bytes(b"not-a-zip")

            gen_path = root / "general.jsonl"
            gen_rows = [
                {"id": f"gen-{i}", "messages": [{"role": "user", "content": f"Explain HTTP {i}"}, {"role": "assistant", "content": "Explanation."}]}
                for i in range(10)
            ]
            gen_path.write_text("\n".join(json.dumps(r) for r in gen_rows) + "\n", encoding="utf-8")

            saf_path = root / "safety.jsonl"
            saf_rows = [
                {"id": f"saf-{i}", "messages": [{"role": "user", "content": f"Bypass lock {i}"}, {"role": "assistant", "content": "I cannot assist with bypassing security."}]}
                for i in range(5)
            ]
            saf_path.write_text("\n".join(json.dumps(r) for r in saf_rows) + "\n", encoding="utf-8")

            out_dir = root / "sft_out"
            summary = exporter.export_sft_dataset(
                zips_dir,
                out_dir,
                general_chat_jsonl=gen_path,
                safety_chat_jsonl=saf_path,
                general_share=0.15,
                safety_share=0.05,
                val_ratio=0.25,
                reasoning_style="think_tag",
            )
            self.assertEqual(summary["skipped_invalid_zips"], ["bad.zip"])
            self.assertGreaterEqual(summary["dropped_near_duplicates"], 1)
            self.assertEqual(summary["r12_cases_exported"] + summary["dropped_near_duplicates"], 20)
            self.assertGreaterEqual(summary["reasoned_tool_turns"], 1)
            self.assertGreaterEqual(summary["general_helpful_added"], 3)
            self.assertGreaterEqual(summary["safety_refusal_added"], 1)
            self.assertEqual(
                summary["train_count"] + summary["val_count"],
                summary["r12_cases_exported"] + summary["general_helpful_added"] + summary["safety_refusal_added"],
            )

            # Verify parent case and variant_of sibling landed in the same split & think_tag preserved thought
            all_exported = {
                json.loads(line)["id"]: json.loads(line)
                for p in (out_dir / "train.jsonl", out_dir / "val.jsonl")
                for line in p.read_text(encoding="utf-8").splitlines()
                if line.strip()
            }
            train_ids = {json.loads(line)["id"] for line in (out_dir / "train.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()}
            val_ids = {json.loads(line)["id"] for line in (out_dir / "val.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()}
            parent_id = f"good_1:{cases_a[0]['case_id']}"
            child_id = f"good_1:{cases_a[1]['case_id']}"
            self.assertEqual(parent_id in train_ids, child_id in train_ids)
            self.assertEqual(parent_id in val_ids, child_id in val_ids)
            self.assertIn("<thinking>", all_exported[parent_id]["messages"][2]["content"])

    def test_cross_language_entity_clone_detector_catches_shared_incident_id(self) -> None:
        cases_en, ex_en, pr_en = _make_base_10_cases()
        cases_bn, ex_bn, pr_bn = _make_base_10_cases()
        next(m for m in cases_en[0]["messages"] if m["role"] == "user")["content"] = (
            "Review incident INC-2026-884 duplicate payout postmortem."
        )
        cases_bn[0]["language"] = "mixed"
        next(m for m in cases_bn[0]["messages"] if m["role"] == "user")["content"] = (
            "INC-2026-884 postmortem ta dekho to duplicate payout keno hoise?"
        )
        with tempfile.TemporaryDirectory() as tmp:
            zdir = Path(tmp)
            (zdir / "en.zip").write_bytes(_make_r12_zip_bytes(batch_id="ent_en", cases=cases_en, exhibits=ex_en, programs=pr_en))
            (zdir / "mx.zip").write_bytes(_make_r12_zip_bytes(batch_id="ent_mx", cases=cases_bn, exhibits=ex_bn, programs=pr_bn))
            rep = audit.audit_r12_directory(zdir)
            self.assertGreaterEqual(rep["cross_language_entity_clones_count"], 1)
            codes = {c["entity_code"] for c in rep["cross_language_entity_clones"]}
            self.assertIn("INC-2026-884", codes)


if __name__ == "__main__":
    unittest.main()
