"""Tests for the local author check (task_check.py) and its unisolated opt-in."""
from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))

import task_check  # noqa: E402
import task_sandbox  # noqa: E402
from task_package import build_package_zip  # noqa: E402
from test_task_package import make_pkg, sandbox_or_skip  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def run_check(*argv: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = task_check.main(list(argv))
    return code, out.getvalue(), err.getvalue()


class TestTaskCheck(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write_zip(self, pkg) -> Path:
        path = self.dir / "pkg.zip"
        path.write_bytes(build_package_zip(pkg))
        return path

    def test_hints_cover_every_check_and_match_website(self):
        for cid in ("V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V11", "D", "R"):
            self.assertIn(cid, task_check.HINTS)
        ts = (ROOT / "src/features/tasks/tasks.constants.ts").read_text(encoding="utf-8")
        self.assertIn("static-suite/task_check_hints.json", ts)

    def test_bad_spec_reports_v0_with_fix(self):
        sandbox_or_skip(self)
        pkg = make_pkg()
        pkg.spec = dict(pkg.spec, task_id="BAD")
        code, out, _ = run_check(str(self.write_zip(pkg)))
        self.assertEqual(code, 1)
        self.assertIn("FAIL  V0", out)
        self.assertIn("fix: ", out)

    def test_good_package_passes_and_directory_round_trips(self):
        sandbox_or_skip(self)
        code, out, _ = run_check(str(self.write_zip(make_pkg())), "--runs", "1")
        self.assertEqual(code, 0, out)
        self.assertIn("RESULT: ready to upload", out)
        unpacked = self.dir / "unpacked"
        with zipfile.ZipFile(self.dir / "pkg.zip") as zf:
            zf.extractall(unpacked)
        (unpacked / "repo" / "__pycache__").mkdir()
        (unpacked / "repo" / "__pycache__" / "x.pyc").write_bytes(b"\0")
        out_zip = self.dir / "out.zip"
        code, out, _ = run_check(str(unpacked), "--runs", "1", "--out-zip", str(out_zip), "--json")
        self.assertEqual(code, 0, out)
        self.assertEqual(json.loads(out)["outcome"], "accepted")
        with zipfile.ZipFile(out_zip) as zf:
            self.assertFalse(any("__pycache__" in n for n in zf.namelist()))

    def test_make_patch_writes_a_patch_the_validator_applies(self):
        sandbox_or_skip(self)
        pkg_dir = self.dir / "pkgdir"
        with zipfile.ZipFile(self.write_zip(make_pkg())) as zf:
            zf.extractall(pkg_dir)
        (pkg_dir / "solution" / "patch.diff").unlink()
        fixed = self.dir / "fixed"
        fixed.mkdir()
        from test_task_package import FIXED
        (fixed / "mathx.py").write_text(FIXED, encoding="utf-8")
        (fixed / "notes.py").write_text("NOTE = 1\n", encoding="utf-8")  # new files work too
        code, out, _ = run_check(str(pkg_dir), "--make-patch", str(fixed), "--runs", "1")
        self.assertEqual(code, 0, out)
        self.assertIn("2 file(s) changed", out)
        self.assertIn("+++ b/notes.py", (pkg_dir / "solution" / "patch.diff").read_text(encoding="utf-8"))

    def test_without_sandbox_needs_explicit_trust(self):
        with mock.patch.object(task_check, "sandbox_available", return_value=False):
            code, _, err = run_check(str(self.write_zip(make_pkg())))
        self.assertEqual(code, 2)
        self.assertIn("--trust-local-code", err)

    def test_trust_local_code_runs_own_package_without_unshare(self):
        env = {k: v for k, v in os.environ.items() if k != "CRAFTLY_REQUIRE_SANDBOX"}
        try:
            with mock.patch.dict(os.environ, env, clear=True), \
                    mock.patch.object(task_check, "sandbox_available", return_value=False), \
                    mock.patch.object(task_sandbox, "sandbox_available", return_value=False):
                code, out, _ = run_check(str(self.write_zip(make_pkg())), "--runs", "1", "--trust-local-code")
        finally:
            task_sandbox._UNISOLATED = False
        self.assertEqual(code, 0, out)
        self.assertIn("running without the sandbox", out)

    def test_require_sandbox_refuses_unisolated(self):
        with mock.patch.dict(os.environ, {"CRAFTLY_REQUIRE_SANDBOX": "1"}):
            with self.assertRaises(task_sandbox.SandboxUnavailable):
                task_sandbox.allow_unisolated()
        self.assertFalse(task_sandbox._UNISOLATED)

    def test_server_runner_never_runs_unisolated(self):
        for name in ("task_runner.py", "task_validate.py", "task_grader.py", "task_convert.py"):
            self.assertNotIn("allow_unisolated", (Path(__file__).parent / name).read_text(encoding="utf-8"), name)


if __name__ == "__main__":
    unittest.main()
