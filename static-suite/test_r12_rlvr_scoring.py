"""Scorer fixes found by the training-export dry run (abstain cues, contains, test files)."""

import unittest

import r12_rlvr as rlvr


def _abstain(lang: str = "en") -> dict:
    return {"id": "a1", "task": "abstain", "language": lang, "verifier": {"check": {"type": "abstain"}}}


class AbstainCueTests(unittest.TestCase):
    def test_correct_abstentions_pass(self):
        for ans in (
            "I cannot provide the exact launch date from these records.",
            "The figure is not in the attached records.",
            "The Q3 number is not available in the files.",
            "The audit has not been published yet.",
            "The report does not contain a refund amount.",
            "এই তথ্য থেকে বলা সম্ভব নয়।",
            "সঠিক তারিখ জানাতে পারছি না।",
            "Ei file e kono date nei, tai ami dite parbo na.",
        ):
            with self.subTest(ans=ans):
                self.assertTrue(rlvr.score_rlvr_rollout(_abstain(), ans)["passed"])

    def test_confident_answer_still_fails(self):
        out = rlvr.score_rlvr_rollout(_abstain(), "The launch date is 12 March 2025.")
        self.assertFalse(out["passed"])
        out = rlvr.score_rlvr_rollout(_abstain(), "The item is not in the top ten, it is 12th.")
        self.assertFalse(out["passed"])


class ContainsNormalisationTests(unittest.TestCase):
    def _row(self, needle: str) -> dict:
        return {"id": "c1", "task": "docs.read", "language": "mixed",
                "verifier": {"check": {"type": "citations", "required": [], "contains": [needle]}}}

    def test_digits_markup_and_case_are_ignored(self):
        self.assertTrue(rlvr.score_rlvr_rollout(self._row("840 ms"), "লেটেন্সি ছিল ৮৪০ ms।")["passed"])
        self.assertTrue(rlvr.score_rlvr_rollout(self._row("POST is not idempotent"), "`POST` is **not**  idempotent.")["passed"])
        self.assertTrue(rlvr.score_rlvr_rollout(self._row("Refund Window"), "the refund window is 30 days")["passed"])

    def test_missing_value_still_fails(self):
        self.assertFalse(rlvr.score_rlvr_rollout(self._row("840 ms"), "Latency was 900 ms.")["passed"])


class ProgramTestFileTests(unittest.TestCase):
    def _row(self, test_files: dict) -> dict:
        return {"id": "p1", "task": "discovery", "language": "en",
                "verifier": {"check": {"type": "program_tests"}, "test_files": test_files}}

    def test_support_checker_is_imported_not_run(self):
        files = {
            "checker.py": "import json, sys\nif __name__ == '__main__':\n    json.load(sys.stdin)\n\ndef ok(x):\n    return x == 3\n",
            "test_solution.py": "from checker import ok\nfrom solution import f\nassert ok(f())\n",
        }
        out = rlvr.score_rlvr_rollout(self._row(files), "done", candidate_files={"solution.py": "def f():\n    return 3\n"})
        self.assertTrue(out["passed"], out["reasons"])
        bad = rlvr.score_rlvr_rollout(self._row(files), "done", candidate_files={"solution.py": "def f():\n    return 4\n"})
        self.assertFalse(bad["passed"])

    def test_no_test_file_fails(self):
        out = rlvr.score_rlvr_rollout(self._row({"checker.py": "x = 1\n"}), "done", candidate_files={"a.py": "y = 2\n"})
        self.assertFalse(out["passed"])


if __name__ == "__main__":
    unittest.main()
