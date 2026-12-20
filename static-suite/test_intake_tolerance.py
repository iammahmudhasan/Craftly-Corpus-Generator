import unittest
import zlib

import r12_anti_repetition
import r12_grounding
from fixtures.bangla_prose_gen import bangla_prose
from r12_validator import _is_role_email, _manifest_licence, _same_exact_answer


class CompressionSampleTests(unittest.TestCase):
    def test_bangla_prose_is_not_filler(self):
        text = bangla_prose()
        raw = text.encode("utf-8")
        self.assertGreaterEqual(len(raw) / len(zlib.compress(raw, 6)), 5.0)  # what the old rule measured
        self.assertIsNone(r12_anti_repetition.check_anti_repetition_exhibit("c-1", "e1", text, ".txt"))

    def test_padded_filler_still_fails(self):
        filler = ("শাখার মাসিক আদায় স্বাভাবিক আছে এবং বকেয়া নেই। " * 900).strip()
        self.assertRegex(r12_anti_repetition.check_anti_repetition_exhibit("c-1", "e1", filler, ".txt") or "", r"compresses")

    def test_layout_whitespace_does_not_count(self):
        self.assertEqual(r12_anti_repetition.compression_sample("a \n\t  b\u0995"), b"a b\x95")


class ToleranceTests(unittest.TestCase):
    def test_exact_answer_folds_space_and_nfc(self):
        self.assertTrue(_same_exact_answer(" সকাল  ১০টা\n", "সকাল ১০টা"))
        self.assertTrue(_same_exact_answer("\u09af\u09bc", "\u09df"))
        self.assertFalse(_same_exact_answer("১০টা", "১১টা"))
        self.assertTrue(_same_exact_answer(42, 42))

    def test_role_emails(self):
        self.assertTrue(_is_role_email("iesg@ietf.org"))
        self.assertTrue(_is_role_email("httpbis-chairs@ietf.org"))
        self.assertFalse(_is_role_email("chris.newman@sun.com"))

    def test_licence_spelling(self):
        self.assertEqual(_manifest_licence({"license": "CC-BY-4.0"}), "CC-BY-4.0")
        self.assertEqual(_manifest_licence({"licence": " "}), "")

    def test_skill_message_lists_choices(self):
        self.assertIn("research", ", ".join(sorted(r12_grounding.VALID_SKILLS)))


if __name__ == "__main__":
    unittest.main()
