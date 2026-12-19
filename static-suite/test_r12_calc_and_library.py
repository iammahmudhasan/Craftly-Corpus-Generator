"""calc reads lists and tuples like Python and drops only thousands separators."""
import unittest

from r12_grounding import safe_eval_calc


class CalcTests(unittest.TestCase):
    def test_lists_and_separators(self):
        self.assertEqual(safe_eval_calc("sum([1,2,3])"), 6.0)
        self.assertEqual(safe_eval_calc("min((4,2,9))"), 2.0)
        self.assertEqual(safe_eval_calc("12,500+36,50,000"), 3662500.0)
        self.assertEqual(safe_eval_calc("1,234,567*2"), 2469134.0)
        self.assertEqual(safe_eval_calc("int(7.9)"), 7.0)

    def test_tuple_is_not_one_number(self):
        with self.assertRaisesRegex(ValueError, "not one number"):
            safe_eval_calc("(225 * 1920, 152 * 4100)")


if __name__ == "__main__":
    unittest.main()
