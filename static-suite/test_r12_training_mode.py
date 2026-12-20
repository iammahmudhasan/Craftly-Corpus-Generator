"""training_mode: legacy marker accepted only by training exports; batch mix rules skipped."""

import unittest

import r12_grounding as g


def _case(**over):
    c = {
        "family_id": "fam-1", "template_id": "tpl-1", "split": "train", "skill": "report",
        "rights_status": "cleared_original_work", "approach": "direct_answer",
        "approach_why": "Concise direct response answers the prompt.",
        "review": {"verdict": g.UNREVIEWED_LEGACY_VERDICT, "note": "legacy"},
        "tools_used": [{"name": "unrecorded-legacy-tool", "purpose": "drafting"}],
    }
    c.update(over)
    return c


class UnreviewedLegacyTests(unittest.TestCase):
    def test_upload_gate_rejects_marker(self):
        with self.assertRaisesRegex(ValueError, "review.reviewer is required"):
            g.validate_case_course_metadata("c1", _case(), "Final answer text.")

    def test_review_date_needs_english_digits(self):
        # Python's \d matches Bangla digits; the website rejects them, so the local check must too.
        with self.assertRaisesRegex(ValueError, "English digits"):
            g.validate_case_course_metadata(
                "c1", _case(review={"reviewer": "qa", "date": "২০২৬-১২-২০", "verdict": "approved"}), "x"
            )

    def test_training_mode_accepts_marker_but_not_other_gaps(self):
        try:
            g.validate_case_course_metadata("c1", _case(), "Final answer text.", allow_unreviewed_legacy=True)
        except ValueError as exc:
            self.assertNotIn("review", str(exc))
        with self.assertRaisesRegex(ValueError, "human review object"):
            g.validate_case_course_metadata("c1", _case(review=None), "x", allow_unreviewed_legacy=True)
        with self.assertRaisesRegex(ValueError, "only approved"):
            g.validate_case_course_metadata(
                "c1", _case(review={"reviewer": "qa", "date": "2026-12-01", "verdict": "rejected"}), "x",
                allow_unreviewed_legacy=True,
            )


class BatchIntegrityTests(unittest.TestCase):
    def test_leakage_and_variant_family_still_fail(self):
        meta = [{"family_id": "f1", "split": "train"}, {"family_id": "f1", "split": "evaluation"}]
        with self.assertRaisesRegex(ValueError, "leakage"):
            g.validate_batch_integrity([{"case_id": "a"}, {"case_id": "b"}], meta)
        meta = [{"family_id": "f1", "split": "train"}, {"family_id": "f2", "split": "train"}]
        with self.assertRaisesRegex(ValueError, "variant_of"):
            g.validate_batch_integrity([{"case_id": "a"}, {"case_id": "b", "variant_of": "a"}], meta)

    def test_small_mixed_batch_passes_integrity(self):
        meta = [{"family_id": "f1", "split": "train"}, {"family_id": "f2", "split": "train"}]
        g.validate_batch_integrity([{"case_id": "a"}, {"case_id": "b"}], meta)


if __name__ == "__main__":
    unittest.main()
