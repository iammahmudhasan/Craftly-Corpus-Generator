"""Shape keys equal the website's, and a templated batch is found before the upload (ADR 0019, 0060)."""
import json
import unittest
from pathlib import Path

import corpus_check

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


def check(cases, seen=None):
    pairs, keys = corpus_check.worded_alike(cases, seen)
    return corpus_check.templated(pairs, len(cases)), keys


class CaseShape(unittest.TestCase):
    def test_keys_equal_the_website(self):
        for c in FIXTURE["cases"]:
            self.assertEqual(corpus_check.shape_keys(c["question"], c["answer"]), c["keys"], c["question"])

    def test_numbers_alone_make_no_new_case(self):
        text, _ = check([rent("a", "Karim", 5000), rent("b", "Karim", 7100), *OTHER])
        self.assertIsNone(text, "one of six is under the limit of 20%")
        text, _ = check([rent("a", "Karim", 5000), rent("b", "Karim", 7100), *OTHER[:3]])
        self.assertIn("b like a", text)

    def test_separate_cases_pass_and_few_cases_are_not_judged(self):
        self.assertIsNone(check([rent("a", "Karim", 5000), *OTHER])[0])
        self.assertIsNone(check([rent("a", "Karim", 5000), rent("b", "Karim", 7100)])[0])

    def test_a_template_spread_over_two_zips_is_found(self):
        first, keys = check([rent("a", "Karim", 5000), *OTHER])
        self.assertIsNone(first)
        text, _ = check([rent("z", "Karim", 900), *[case(f"n{i}", f"{w} " * 9, f"{w}s {w}ed " * 9) for i, w in enumerate(["ash", "bok", "cat", "dim"])]], {k: f"one.zip/{c}" for k, c in keys.items()})
        self.assertIn("z like one.zip/a", text)


    def test_the_checker_refuses_a_templated_zip_and_points_at_a_single_pair(self):
        from test_corpus_check import finished

        def same(cases):
            ids = list(cases)
            for n, i in enumerate(ids[1:5]):
                for role, pick in (("user", 0), ("assistant", -1)):
                    source = [m for m in cases[ids[0]]["messages"] if m["role"] == role][pick]
                    [m for m in cases[i]["messages"] if m["role"] == role][pick]["content"] = source["content"] + f" {n + 2}"
        found = [w for _, w in corpus_check.check_zip(finished(same))]
        self.assertTrue(any(w.startswith("Templated cases: 4 of 15") for w in found), found[:5])
        self.assertFalse(any("Templated" in w for _, w in corpus_check.check_zip(finished())), "the example batch of the prompt is not templated")

if __name__ == "__main__":
    unittest.main()
