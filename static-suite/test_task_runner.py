"""Tests for the coding-task runner and the R12 code.debug converter (no network)."""
from __future__ import annotations

import hashlib
import io
import json
import os
import sys
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(__file__))

import task_runner  # noqa: E402
from task_convert import convert_archive, starting_repo  # noqa: E402
from task_package import build_package_zip, read_package  # noqa: E402
from test_task_package import BUGGY, FIXED, VISIBLE, make_pkg, sandbox_or_skip  # noqa: E402


class FakeQueue:
    def __init__(self, raw: bytes, sha: str | None = None):
        self.raw = raw
        self.tasks = [{"task_id": "ct-test-clamp-1", "claim_token": "t", "url": "u", "package_sha256": sha or hashlib.sha256(raw).hexdigest()}]
        self.reports: list[dict] = []
        self.sweeps = 0

    def post(self, endpoint, action, body):
        if action == "task_queue_claim":
            out, self.tasks = self.tasks, []
            return {"tasks": out}
        if action == "task_custody_sweep":
            self.sweeps += 1
            return {"processed": 1, "by_result": {"split": 1}} if self.sweeps == 1 else {"processed": 0, "by_result": {}}
        self.reports.append(body)
        return {"status": body["report"]["outcome"]}


class TestRunner(unittest.TestCase):
    def setUp(self):
        sandbox_or_skip(self)
        self._post, self._download = task_runner._post, task_runner._download

    def tearDown(self):
        task_runner._post, task_runner._download = self._post, self._download

    def run_with(self, q: FakeQueue) -> dict:
        task_runner._post = q.post
        task_runner._download = lambda url: q.raw
        self.assertEqual(task_runner.main(["--endpoint", "https://x.test", "--runs", "2"]), 0)
        self.assertEqual(len(q.reports), 1)
        self.assertEqual(q.sweeps, 2)  # custody runs after validation until nothing is left
        return q.reports[0]

    def test_accepts_and_reports_without_source(self):
        report = self.run_with(FakeQueue(build_package_zip(make_pkg())))
        self.assertEqual(report["report"]["outcome"], "accepted")
        self.assertEqual(report["claim_token"], "t")
        self.assertNotIn("return hi", json.dumps(report))

    def test_hash_mismatch_is_a_runner_error(self):
        report = self.run_with(FakeQueue(build_package_zip(make_pkg()), sha="0" * 64))
        self.assertEqual(report["report"]["outcome"], "error")

    def test_task_id_must_match_the_upload(self):
        pkg = make_pkg()
        pkg.spec["task_id"] = "ct-something-else"
        report = self.run_with(FakeQueue(build_package_zip(pkg)))
        self.assertEqual(report["report"]["outcome"], "rejected")


def r12_zip(cases: list[dict], programs: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("cases.jsonl", "\n".join(json.dumps(c) for c in cases))
        for k, v in programs.items():
            zf.writestr(k, v)
    return buf.getvalue()


def debug_case(cid: str, target: str, replacement: str, lang: str = "en") -> dict:
    return {
        "case_id": cid, "task": "code.debug", "language": lang, "difficulty": "hard",
        "messages": [
            {"role": "system", "content": "agent"},
            {"role": "user", "content": "clamp ignores the upper bound, please fix mathx.py"},
            {"role": "assistant", "tool_calls": [{"id": "t1", "name": "file.edit",
             "arguments": {"path": "./mathx.py", "target": target, "replacement": replacement}}]},
        ],
    }


HIGH_TEST = VISIBLE + "\n    def test_high(self):\n        self.assertEqual(clamp(50, 0, 10), 10)\n"


class TestConvert(unittest.TestCase):
    def test_undo_edits(self):
        case = debug_case("c1", "    return x\n\n\ndef double", "    if x > hi:\n        return hi\n    return x\n\n\ndef double")
        self.assertEqual(starting_repo(case, {"mathx.py": FIXED}), {"mathx.py": BUGGY})
        self.assertIsNone(starting_repo(debug_case("c2", "a", "not there"), {"mathx.py": FIXED}))

    def test_convert_archive(self):
        sandbox_or_skip(self)
        good = debug_case("r1-0001", "    return x\n\n\ndef double", "    if x > hi:\n        return hi\n    return x\n\n\ndef double", lang="mixed")
        broken = debug_case("r1-0002", "    return x\n\n\ndef double", "    if x > hi:\n        return lo\n    return x\n\n\ndef double")
        raw = r12_zip([good, broken, {"case_id": "r1-0003", "task": "reasoning.math"}], {
            "programs/r1-0001/mathx.py": FIXED, "programs/r1-0001/test_clamp.py": HIGH_TEST,
            "programs/r1-0002/mathx.py": FIXED.replace("return hi", "return lo"), "programs/r1-0002/test_clamp.py": HIGH_TEST,
        })
        pkgs, skipped = convert_archive(raw, "7633", sys.executable)
        self.assertEqual([p.spec["task_id"] for p in pkgs], ["ct-r12-7633-r1-0001"])
        self.assertEqual(skipped, [{"archive": "7633", "case_id": "r1-0002", "reason": "stored fix does not pass its own tests"}])
        spec = read_package(build_package_zip(pkgs[0])).spec
        self.assertEqual(spec["grader"]["fail_to_pass"], ["test_clamp.py::TestClamp::test_high"])
        self.assertEqual(spec["grader"]["pass_to_pass"], ["test_clamp.py::TestClamp::test_double", "test_clamp.py::TestClamp::test_low"])
        self.assertEqual(spec["provenance"]["source_ref"], "r12:7633/r1-0001")
        self.assertEqual((spec["statement_language"], spec["difficulty_claim"]), ("mixed", "hard"))
        self.assertEqual(pkgs[0].repo, {"mathx.py": BUGGY})


if __name__ == "__main__":
    unittest.main()
