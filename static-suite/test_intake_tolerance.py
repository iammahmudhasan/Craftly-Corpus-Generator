import unittest
import zlib

import r12_anti_repetition
import r12_grounding
from fixtures.bangla_prose_gen import bangla_prose
import r12_note_fields
from r12_validator import _is_role_email, _manifest_licence, _refusal_needs_exhibit, _same_exact_answer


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
        for a in ("python-dev@python.org", "ietf-http-wg@w3.org", "user@mail.example.com", "jose-reg-review@ietf.org", "cbor@ietf.org", "redacted@example.invalid"):
            self.assertTrue(_is_role_email(a), a)
        self.assertFalse(_is_role_email("someone@notietf.org"))
        for a in ("chris.newman@sun.com", "john-ietf@jck.com", "lukasz@python.org", "python-fan@gmail.com"):
            self.assertFalse(_is_role_email(a), a)

    def test_licence_spelling(self):
        self.assertEqual(_manifest_licence({"license": "CC-BY-4.0"}), "CC-BY-4.0")
        self.assertEqual(_manifest_licence({"licence": " "}), "")

    def test_skill_message_lists_choices(self):
        self.assertIn("research", ", ".join(sorted(r12_grounding.VALID_SKILLS)))


class NullAndPagelessTests(unittest.TestCase):
    def test_null_note_fields_mean_absent(self):
        case = {"task": "reasoning.math", "script": "latin", "answer": "12", "refusal_kind": None, "spans_required": None,
                "messages": [{"role": "user", "content": "6 + 6?"}, {"role": "assistant", "content": "12"}]}
        self.assertIsNone(r12_note_fields.validate_note_fields("c-1", case, {}))

    def test_pageless_holds_need_no_exhibit(self):
        for kind in ("empty_return", "tool_error", "timeout"):
            self.assertFalse(_refusal_needs_exhibit({"refusal_kind": kind}))
        for kind in ("relation_missing", "entity_missing", "conflict", "superseded", None):
            self.assertTrue(_refusal_needs_exhibit({"refusal_kind": kind}))


if __name__ == "__main__":
    unittest.main()
