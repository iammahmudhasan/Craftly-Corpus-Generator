import unittest

import r12_note_fields as nf

EX = {"e1": "Fee: ৪৫০ টাকা (2025). Old fee: ৪৫০ টাকা was proposed."}


class NoteFieldTests(unittest.TestCase):
    def test_absent_fields_pass(self):
        self.assertIsNone(nf.validate_note_fields("n-1", {"answer": "x"}, EX))

    def test_answer_span_and_script(self):
        case = {"answer": "৪৫০ টাকা", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13, "occurrence": 1}, "script": "bn"}
        self.assertIsNone(nf.validate_note_fields("n-1", case, EX))

    def test_repeated_answer_needs_occurrence(self):
        case = {"answer": "৪৫০ টাকা", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13}}
        self.assertIn("occurs 2 times", nf.validate_note_fields("n-1", case, EX))

    def test_span_must_equal_answer(self):
        case = {"answer": "৪৫০", "answer_span": {"exhibit_id": "e1", "char_start": 5, "char_end": 13, "occurrence": 1}}
        self.assertIn("must equal the answer", nf.validate_note_fields("n-1", case, EX))

    def test_bad_script_and_refusal_kind(self):
        self.assertIn("script must be", nf.validate_note_fields("n-1", {"answer": "x", "script": "roman"}, EX))
        self.assertIn("only on abstain", nf.validate_note_fields("n-1", {"answer": "x", "task": "research.web", "refusal_kind": "missing_entity"}, EX))


if __name__ == "__main__":
    unittest.main()
