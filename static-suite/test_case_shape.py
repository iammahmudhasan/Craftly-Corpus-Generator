"""Shape keys equal the website's, and a templated batch is found before the upload (ADR 0019, 0060)."""
import json
import unittest
from pathlib import Path

import r12_case_shape as shape

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "case_shape_cases.json").read_text(encoding="utf-8"))


def case(cid, question, answer):
    return {"case_id": cid, "messages": [{"role": "user", "content": question}, {"role": "assistant", "content": answer}]}


def rent(cid, name, n):
    return case(cid, f"{name} rents a shop for {n} taka a month and pays a yearly service charge of {n // 5} taka. What does the shop cost in a whole year?",
                f"The rent for twelve months is {n * 12} taka, and with the charge of {n // 5} taka the shop costs {n * 12 + n // 5} taka a year.")


OTHER = [case(f"o{i}", q, a) for i, (q, a) in enumerate([
    ("Which page of the port history says why the railway wanted jetties on the river?", "The second page: tea and jute had to reach the ships without a boat in between."),
    ("My function drops the last row of a file; where is the mistake in this loop?", "The loop ends one step early because the range leaves out the final index, so read to the length."),
    ("Summarise the leave rule for a new teacher in two plain sentences, please.", "A new teacher earns leave from the first month. Unused days move to the next year, up to the written limit."),
    ("Is the vaccine notice from the ministry still in force after the later circular?", "No. The later circular replaces it, and only the part on cold storage stays as it was."),
])]


class CaseShape(unittest.TestCase):
    def test_keys_equal_the_website(self):
        for c in FIXTURE["cases"]:
            self.assertEqual(shape.shape_keys(c["question"], c["answer"]), c["keys"], c["question"])

    def test_numbers_alone_make_no_new_case(self):
        text, _ = shape.templated_cases([rent("a", "Karim", 5000), rent("b", "Karim", 7100), *OTHER])
        self.assertIsNone(text, "one of six is under the limit of 20%")
        text, _ = shape.templated_cases([rent("a", "Karim", 5000), rent("b", "Karim", 7100), *OTHER[:3]])
        self.assertIn("b is worded like a", text)

    def test_separate_cases_pass_and_few_cases_are_not_judged(self):
        self.assertIsNone(shape.templated_cases([rent("a", "Karim", 5000), *OTHER])[0])
        self.assertIsNone(shape.templated_cases([rent("a", "Karim", 5000), rent("b", "Karim", 7100)])[0])

    def test_a_template_spread_over_two_zips_is_found(self):
        first, keys = shape.templated_cases([rent("a", "Karim", 5000), *OTHER])
        self.assertIsNone(first)
        text, _ = shape.templated_cases([rent("z", "Karim", 900), *[case(f"n{i}", f"{w} " * 9, f"{w}s {w}ed " * 9) for i, w in enumerate(["ash", "bok", "cat", "dim"])]], {k: f"one.zip/{c}" for k, c in keys.items()})
        self.assertIn("z is worded like one.zip/a", text)


if __name__ == "__main__":
    unittest.main()
