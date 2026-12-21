import json
import pathlib
import unittest

from r12_grounding import safe_eval_calc
from r12_own_check import validate_own_check

FIXTURE = pathlib.Path(__file__).resolve().parent / "fixtures" / "own_check_cases.json"


class OwnCheckTest(unittest.TestCase):
    def test_fixture(self):
        for row in json.loads(FIXTURE.read_text(encoding="utf-8")):
            with self.subTest(row["name"]):
                err = validate_own_check("t-1", row["case"])
                if row["error"] is None:
                    self.assertIsNone(err)
                else:
                    self.assertIsNotNone(err)
                    self.assertIn(row["error"], err)

    def test_calc_round_is_decimal_half_even(self):
        # The prompt: calc prints round(2.675, 2) as 2.68; ties go to the even digit.
        for expr, want in [("round(2.675, 2)", 2.68), ("round(2.5)", 2.0), ("round(3.5)", 4.0), ("round(-2.5)", -2.0)]:
            self.assertEqual(safe_eval_calc(expr), want, expr)


if __name__ == "__main__":
    unittest.main()
