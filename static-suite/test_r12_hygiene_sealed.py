import unittest

import r12_note_fields as nf
import r12_sealed as sealed
import r12_text_hygiene as hyg

AFTER = hyg.TEXT_HYGIENE_REQUIRED_FROM + 60
BEFORE = hyg.TEXT_HYGIENE_REQUIRED_FROM - 60


class TextHygieneTests(unittest.TestCase):
    def test_bangla_joiner_stays(self):
        self.assertIsNone(hyg.text_hygiene_problem("কি\u200dছু ঠিক"))

    def test_invisible_characters_fail(self):
        self.assertIn("zero-width space", hyg.text_hygiene_problem("a\u200bb"))
        self.assertIn("byte-order mark", hyg.text_hygiene_problem("\ufefftext"))
        self.assertIn("not inside a Bangla word", hyg.text_hygiene_problem("a\u200db"))

    def test_nfc_required(self):
        self.assertIn("NFC", hyg.text_hygiene_problem("\u09df"))

    def test_required_only_after_the_date(self):
        self.assertIsNone(hyg.validate_text_hygiene("h-1", {"q": "a\u00adb"}, {}, now=BEFORE))
        self.assertIn("q contains a soft hyphen", hyg.validate_text_hygiene("h-1", {"q": "a\u00adb"}, {}, now=AFTER))
        self.assertIn('exhibit "e1"', hyg.validate_text_hygiene("h-1", {}, {"e1": "x\u200ey"}, now=AFTER))


class SealedTests(unittest.TestCase):
    def q(self, content, **kw):
        return {"split": "sealed", "answer": "14 March 2019", "messages": [{"role": "user", "content": content}], **kw}

    def test_exact_answer_passes(self):
        self.assertIsNone(sealed.validate_sealed_case("s-1", self.q("When did the rule start?")))

    def test_choices_fail(self):
        self.assertIn("may not offer choices", sealed.validate_sealed_case("s-1", self.q("When?\nA) 2018\nB) 2019\nC) 2020")))
        self.assertIn("may not offer choices", sealed.validate_sealed_case("s-1", self.q("নিচের কোনটি সঠিক?")))

    def test_answer_required_and_short(self):
        self.assertIn("exact answer", sealed.validate_sealed_case("s-1", self.q("When?", answer="")))
        self.assertIn("one line", sealed.validate_sealed_case("s-1", self.q("When?", answer="a\nb")))
        self.assertIsNone(sealed.validate_sealed_case("s-1", self.q("When?", answer="", task="abstain")))
        self.assertIsNone(sealed.validate_sealed_case("s-1", self.q("When?", answer="", split="test")))


class SpanListTests(unittest.TestCase):
    EX = {"e1": "Rule A holds here. Filler text. Rule B holds too."}
    SPANS = [{"exhibit_id": "e1", "char_start": 0, "char_end": 17}, {"exhibit_id": "e1", "char_start": 32, "char_end": 49}]

    def test_pair_in_order_passes(self):
        case = {"answer": "Yes", "answer_span": self.SPANS, "spans_required": "all", "script": "latin"}
        self.assertIsNone(nf.validate_note_fields("n-2", case, self.EX, now=AFTER))

    def test_pair_needs_mode(self):
        self.assertIn("spans_required", nf.validate_note_fields("n-2", {"answer": "Yes", "answer_span": self.SPANS, "script": "latin"}, self.EX, now=AFTER))
        # The intake contract dropped the source-order rule; overlaps still fail.
        rev = {"answer": "Yes", "answer_span": self.SPANS[::-1], "spans_required": "all", "script": "latin"}
        self.assertIsNone(nf.validate_note_fields("n-2", rev, self.EX, now=AFTER))
        lap = {"answer": "Yes", "answer_span": [self.SPANS[0], {**self.SPANS[0], "char_start": 2}], "spans_required": "any", "script": "latin"}
        self.assertIn("overlaps", nf.validate_note_fields("n-2", lap, self.EX, now=AFTER))
        self.assertIn("goes with an answer_span list", nf.validate_note_fields("n-2", {"answer": "Yes", "spans_required": "all", "script": "latin"}, self.EX, now=AFTER))


if __name__ == "__main__":
    unittest.main()
