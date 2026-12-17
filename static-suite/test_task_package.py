"""Tests for craftly-task/1 packages: format rules, diffs, grader and ingest validation."""
from __future__ import annotations

import copy
import io
import os
import sys
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(__file__))

import task_sandbox  # noqa: E402
from task_diff import apply_patch, changed_new_lines, make_patch, parse_unified_diff  # noqa: E402
from task_grader import grade  # noqa: E402
from task_package import (  # noqa: E402
    TaskPackage,
    TaskPackageError,
    build_package_zip,
    compute_tier,
    content_fingerprint,
    read_package,
)
from task_validate import stub_functions, validate_package, validate_package_bytes  # noqa: E402

BUGGY = '''def clamp(x, lo, hi):
    """Clamp x into [lo, hi]."""
    if x < lo:
        return lo
    return x


def double(x):
    return 2 * x
'''
FIXED = BUGGY.replace("    if x < lo:\n        return lo\n    return x", "    if x < lo:\n        return lo\n    if x > hi:\n        return hi\n    return x")
VISIBLE = '''import unittest
from mathx import clamp, double


class TestClamp(unittest.TestCase):
    def test_low(self):
        self.assertEqual(clamp(-5, 0, 10), 0)

    def test_double(self):
        self.assertEqual(double(4), 8)
'''
HIDDEN = '''import unittest
from mathx import clamp


class TestHigh(unittest.TestCase):
    def test_high(self):
        self.assertEqual(clamp(50, 0, 10), 10)
        self.assertEqual(clamp(10, 0, 10), 10)
'''


def make_pkg(**over) -> TaskPackage:
    spec = {
        "format": "craftly-task/1",
        "task_id": "ct-test-clamp-1",
        "kind": "bugfix",
        "language": "python",
        "runtime": {"python": f"{sys.version_info.major}.{sys.version_info.minor}", "image": None, "network": False},
        "statement": "clamp() never limits values above hi; make it respect the upper bound.",
        "statement_language": "en",
        "grader": {
            "runner": "python-unittest",
            "fail_to_pass": ["test_high.py::TestHigh::test_high"],
            "pass_to_pass": ["test_clamp.py::TestClamp::test_low", "test_clamp.py::TestClamp::test_double"],
            "timeout_sec": 30,
        },
        "protected_paths": [],
        "provenance": {"origin": "original", "upstream_url": None, "upstream_commit": None, "spdx_licence": None},
        "difficulty_claim": "easy",
    }
    pkg = TaskPackage(
        spec=spec,
        repo={"mathx.py": BUGGY},
        visible={"test_clamp.py": VISIBLE},
        hidden={"test_high.py": HIDDEN},
        patch=make_patch({"mathx.py": BUGGY}, {"mathx.py": FIXED}),
    )
    for k, v in over.items():
        setattr(pkg, k, v)
    return pkg


def zip_of(entries: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, text in entries.items():
            zf.writestr(name, text)
    return buf.getvalue()


class TestFormat(unittest.TestCase):
    def test_round_trip(self):
        pkg = make_pkg()
        back = read_package(build_package_zip(pkg))
        self.assertEqual(back.repo, pkg.repo)
        self.assertEqual(back.hidden, pkg.hidden)
        self.assertEqual(content_fingerprint(back), content_fingerprint(pkg))

    def test_rejects_unsafe_and_stray_paths(self):
        raw = build_package_zip(make_pkg())
        for bad in ("../evil.py", "repo/.git/config", "notes.txt"):
            with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                entries = {i.filename: zf.read(i).decode() for i in zf.infolist()}
            entries[bad] = "x"
            with self.assertRaises(TaskPackageError, msg=bad):
                read_package(zip_of(entries))

    def test_spec_rules(self):
        cases = [
            ("task_id", "Bad Id"),
            ("runtime", {"python": "2.7", "image": None, "network": False}),
            ("runtime", {"python": "3.12", "image": None, "network": True}),
        ]
        for key, value in cases:
            pkg = make_pkg()
            pkg.spec[key] = value
            with self.assertRaises(TaskPackageError, msg=key):
                read_package(build_package_zip(pkg))
        pkg = make_pkg()
        pkg.spec["grader"]["fail_to_pass"] = ["missing.py::A::b"]
        with self.assertRaises(TaskPackageError):
            read_package(build_package_zip(pkg))
        pkg = make_pkg()
        pkg.spec["provenance"] = {"origin": "open-source", "spdx_licence": "GPL-3.0", "upstream_url": "https://x", "upstream_commit": "0" * 40}
        with self.assertRaises(TaskPackageError):
            read_package(build_package_zip(pkg))

    def test_tier(self):
        self.assertEqual(compute_tier(make_pkg(hidden={})), "A")
        self.assertEqual(compute_tier(make_pkg()), "A")  # hidden tests but a toy repo
        big = {f"m{i}.py": "\n".join(f"x{j} = {j}" for j in range(80)) for i in range(5)}
        self.assertEqual(compute_tier(make_pkg(repo={**big, "mathx.py": BUGGY})), "B")


class TestDiff(unittest.TestCase):
    def test_make_and_apply(self):
        before = {"a.py": "1\n2\n3\n", "gone.py": "x\n"}
        after = {"a.py": "1\ntwo\n3\n", "new.py": "n\n"}
        self.assertEqual(apply_patch(before, make_patch(before, after)), after)

    def test_context_mismatch_is_refused(self):
        patch = make_patch({"a.py": "1\n2\n"}, {"a.py": "1\n3\n"})
        with self.assertRaises(TaskPackageError):
            apply_patch({"a.py": "1\nX\n"}, patch)

    def test_changed_lines(self):
        patch = make_patch({"mathx.py": BUGGY}, {"mathx.py": FIXED})
        self.assertEqual(changed_new_lines(patch)["mathx.py"], {5, 6})
        self.assertEqual(len(parse_unified_diff(patch)), 1)

    def test_stub(self):
        stub = stub_functions(FIXED, {5})
        self.assertIn("return None", stub)
        self.assertIn("def double(x):\n    return 2 * x", stub)


def sandbox_or_skip(test: unittest.TestCase) -> None:
    if task_sandbox.sandbox_available():
        return
    if os.environ.get("CRAFTLY_REQUIRE_SANDBOX") == "1":
        test.fail("CRAFTLY_REQUIRE_SANDBOX=1 but unshare -rn is unavailable")
    test.skipTest("unshare -rn unavailable")


class TestGrader(unittest.TestCase):
    def setUp(self):
        sandbox_or_skip(self)
        self.pkg = make_pkg()

    def test_reference_fix_scores_one(self):
        self.assertEqual(grade(self.pkg, candidate_patch=self.pkg.patch)["reward"], 1.0)
        self.assertEqual(grade(self.pkg, candidate_files={"mathx.py": FIXED})["reward"], 1.0)

    def test_untouched_repo_scores_zero(self):
        r = grade(self.pkg)
        self.assertEqual(r["reward"], 0.0)
        self.assertEqual(r["failing"], ["test_high.py::TestHigh::test_high"])
        self.assertEqual(r["failing_hidden"], 1)

    def test_editing_tests_gains_nothing(self):
        cheat = {"test_high.py": HIDDEN.replace("10)", "50)"), "test_clamp.py": None}
        self.assertEqual(grade(self.pkg, candidate_files=cheat)["reward"], 0.0)

    def test_monkeypatching_unittest_scores_zero(self):
        hack = BUGGY + "\nimport unittest\nunittest.TestCase.assertEqual = lambda *a, **k: None\n"
        r = grade(self.pkg, candidate_files={"mathx.py": hack})
        self.assertEqual((r["reward"], r["status"]), (0.0, "tampered"))

    def test_no_network(self):
        net = FIXED + "\nimport socket\nsocket.create_connection(('1.1.1.1', 80), timeout=3)\n"
        self.assertEqual(grade(self.pkg, candidate_files={"mathx.py": net})["reward"], 0.0)

    def test_timeout(self):
        self.pkg.spec["grader"]["timeout_sec"] = 10
        spin = FIXED + "\nwhile True:\n    pass\n"
        self.assertEqual(grade(self.pkg, candidate_files={"mathx.py": spin})["status"], "timeout")


class TestValidate(unittest.TestCase):
    def setUp(self):
        sandbox_or_skip(self)

    def status(self, report: dict) -> dict:
        return {c["id"]: c["status"] for c in report["checks"]}

    def test_good_package_is_accepted(self):
        report = validate_package_bytes(build_package_zip(make_pkg()))
        self.assertEqual(report["outcome"], "accepted", report["checks"])
        st = self.status(report)
        self.assertEqual([st[k] for k in ("V1", "V2", "V3", "D", "V5", "V6", "V7")], ["pass"] * 7)

    def test_already_solved_is_rejected(self):
        pkg = make_pkg(repo={"mathx.py": FIXED}, patch=make_patch({"mathx.py": FIXED}, {"mathx.py": FIXED + "\n# note\n"}))
        self.assertEqual(self.status(validate_package(pkg))["V1"], "fail")

    def test_wrong_fix_is_rejected(self):
        wrong = FIXED.replace("return hi", "return lo")
        pkg = make_pkg(patch=make_patch({"mathx.py": BUGGY}, {"mathx.py": wrong}))
        self.assertEqual(self.status(validate_package(pkg))["V3"], "fail")

    def test_fix_that_edits_tests_is_rejected(self):
        pkg = make_pkg()
        pkg.repo = {**pkg.repo, "test_clamp.py": VISIBLE}
        pkg.visible = {"test_clamp2.py": VISIBLE}
        pkg.spec = copy.deepcopy(pkg.spec)
        pkg.spec["protected_paths"] = ["test_clamp.py"]
        pkg.spec["grader"]["pass_to_pass"] = []
        pkg.patch = make_patch({"mathx.py": BUGGY, "test_clamp.py": VISIBLE}, {"mathx.py": FIXED, "test_clamp.py": VISIBLE + "\n"})
        self.assertEqual(self.status(validate_package(pkg))["V4"], "fail")

    def test_weak_tests_are_rejected(self):
        weak = HIDDEN.replace(
            "self.assertEqual(clamp(50, 0, 10), 10)\n        self.assertEqual(clamp(10, 0, 10), 10)",
            "self.assertNotEqual(clamp(50, 0, 10), 50)",
        )
        pkg = make_pkg(hidden={"test_high.py": weak})
        pkg.spec["grader"]["pass_to_pass"] = ["test_clamp.py::TestClamp::test_double"]
        report = validate_package(pkg)
        self.assertEqual(self.status(report)["V5"], "fail")
        self.assertEqual(report["outcome"], "rejected")

    def test_flaky_tests_are_rejected(self):
        flaky = HIDDEN + "\n\nclass TestFlaky(unittest.TestCase):\n    def test_coin(self):\n        import os\n        self.assertEqual(os.urandom(1)[0] % 2, 0)\n"
        report = validate_package(make_pkg(hidden={"test_high.py": flaky}), runs=8)
        self.assertEqual(self.status(report)["D"], "fail")

    def test_report_holds_no_source(self):
        report = validate_package_bytes(build_package_zip(make_pkg()))
        text = repr(report)
        self.assertNotIn("assertEqual", text)
        self.assertNotIn("return hi", text)


if __name__ == "__main__":
    unittest.main()
