import unittest

import r12_note_fields as nf

EX = {"e1": "Fee: ৪৫০ টাকা (2025). Old fee: ৪৫০ টাকা was proposed."}
BEFORE = nf.NOTE_FIELDS_REQUIRED_FROM - 60
AFTER = nf.NOTE_FIELDS_REQUIRED_FROM + 60


class NoteFieldTests(unittest.TestCase):
    def test_absent_fields_pass_before_the_date(self):
        self.assertIsNone(nf.validate_note_fields("n-1", {"answer": "x"}, EX, now=BEFORE))

    def test_script_and_refusal_kind_required_after_the_date(self):
        self.assertIn("script is required", nf.validate_note_fields("n-1", {"answer": "x"}, EX, now=AFTER))
        refusal = {"answer": "x", "script": "bn", "approach": "abstain"}
        self.assertIn("refusal_kind is required", nf.validate_note_fields("n-1", refusal, EX, now=AFTER))
        self.assertIsNone(nf.validate_note_fields("n-1", {**refusal, "refusal_kind": "relation_missing"}, EX, now=AFTER))
        self.assertIsNone(nf.validate_note_fields("n-1", {"answer": "x", "script": "romanised"}, EX, now=AFTER))

    def test_answer_span_and_script(self):
        case = {"answer": "৪৫০ টাকা", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13, "occurrence": 1}, "script": "bn"}
        self.assertIsNone(nf.validate_note_fields("n-1", case, EX, now=AFTER))

    def test_repeated_answer_needs_occurrence(self):
        case = {"answer": "৪৫০ টাকা", "script": "bn", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13}}
        self.assertIn("occurs 2 times", nf.validate_note_fields("n-1", case, EX, now=AFTER))

    def test_span_must_be_quoted_by_the_answer(self):
        case = {"answer": "৪৫০", "script": "bn", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13, "occurrence": 1}}
        self.assertIn("is not in the answer or the final message", nf.validate_note_fields("n-1", case, EX, now=AFTER))

    def test_longer_answer_that_quotes_the_span_passes(self):
        case = {"answer": "মোট ৪৫০ টাকা লাগবে", "script": "bn", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13, "occurrence": 1}}
        self.assertIsNone(nf.validate_note_fields("n-1", case, EX, now=AFTER))

    def test_bad_script_and_refusal_kind(self):
        self.assertIn("script must be", nf.validate_note_fields("n-1", {"answer": "x", "script": "roman"}, EX, now=BEFORE))
        wrong_name = {"answer": "x", "script": "bn", "task": "abstain", "refusal_kind": "missing_entity"}
        self.assertIn('"tool_error" or "timeout"', nf.validate_note_fields("n-1", wrong_name, EX, now=AFTER))
        self.assertIn("only on abstain or hold_after_search", nf.validate_note_fields("n-1", {"answer": "x", "script": "bn", "task": "research.web", "refusal_kind": "entity_missing"}, EX, now=AFTER))


if __name__ == "__main__":
    unittest.main()
