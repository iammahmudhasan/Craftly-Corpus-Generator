"""Rejections a member worked around with a fix_rejects.py script (21 Dec 2026).

Four were validator faults, fixed in all three runtimes:
- calc/python.run operands the model ran were "not traceable";
- explanation values written in Bangla digits never matched;
- an explanation value that rounds its receipt (42.857 -> 43) was refused;
- markdown marks or curly quotes in the final message broke the answer_span quote.
One was a hole the script used: a number in backticks skipped the number check.
"""
from __future__ import annotations

import unittest

import r12_grounding as g
from r12_note_fields import squash_text


def _calc_case(expr: str, final: str, user: str) -> list[dict]:
    rec = g.make_calc_receipt(expr, "k1")
    return [
        {"role": "user", "content": user},
        {"role": "assistant", "content": "Computing.", "tool_calls": [{"id": "k1", "name": "calc", "arguments": {"expression": expr}}]},
        {"role": "tool", "tool_call_id": "k1", "content": rec["stdout"], "execution_receipt": rec},
        {"role": "assistant", "content": final},
    ]


class MemberRejectTests(unittest.TestCase):
    def run_trace(self, msgs: list[dict], exhibits: dict[str, str] | None = None) -> None:
        g.validate_case_receipts_doc_read_and_numbers("t-1", "reasoning.math", msgs, exhibits or {"e1": "rate sheet"}, msgs[-1]["content"], msgs[-1]["content"])

    def test_calc_operand_is_traceable(self) -> None:
        msgs = _calc_case("(1800*28+4500)*12", "Over 12 months the yearly cost is 658800 taka.", "1800 sq ft at 28 taka plus 4500 a month. Yearly cost?")
        self.run_trace(msgs)

    def test_backticked_number_is_still_checked(self) -> None:
        msgs = _calc_case("2*500", "Two fees make `1000` taka; with tax it is `14800` taka.", "Rush fee is 500 taka, twice.")
        with self.assertRaisesRegex(ValueError, 'number .14800. in answer is not traceable'):
            self.run_trace(msgs)

    def test_code_in_backticks_is_still_skipped(self) -> None:
        self.assertEqual(g.unwrap_prose_code("seed `random.Random(42)` and `১,০৯০.৫০` টাকা"), "seed `random.Random(42)` and ১,০৯০.৫০ টাকা")

    def test_quote_survives_markdown_and_curly_quotes(self) -> None:
        self.assertIn(squash_text("P4, P2, P5"), squash_text("নিলে `P4`, `P2`, `P5` সবচেয়ে ভালো"))
        self.assertIn(squash_text('"Notice: tariff"'), squash_text("লেখা আছে: “Notice: tariff” [e1]"))
        self.assertIn(squash_text("বিল: ৭৮০ টাকা"), squash_text("মাসিক **বিল: ৭৮০ টাকা**"))


if __name__ == "__main__":
    unittest.main()
