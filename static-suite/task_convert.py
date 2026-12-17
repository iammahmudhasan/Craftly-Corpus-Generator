"""Convert R12 `code.debug` cases into tier A craftly-task/1 packages (ADR 0014 §7).

    python -I static-suite/task_convert.py corpus_006947.zip ... --out-dir tasks/

Each case stores its final files under programs/<case_id>/ and its edits as file.edit
calls. Undoing the edits gives the starting repo; the case's test files become visible
tests. The tests are run before and after the fix in the sandbox: tests that go from
failing to passing are fail_to_pass, tests that pass both times are pass_to_pass. A case
whose stored fix does not pass its own tests is skipped and listed as a defect.
Converted tasks have no hidden tests, so they are always tier A.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from task_diff import make_patch  # noqa: E402
from task_package import FORMAT, STATEMENT_LANGUAGES, TaskPackage, build_package_zip, spec_errors  # noqa: E402
from task_sandbox import find_python, run_tests  # noqa: E402

DEFAULT_PYTHON = "3.12"
TIMEOUT_SEC = 60


def _is_test(path: str) -> bool:
    name = Path(path).name
    return name.endswith(".py") and (name.startswith("test_") or name.endswith("_test.py"))


def _slug(text: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9-]", "-", text.lower())).strip("-")


def _statement(case: dict) -> str:
    for m in case.get("messages") or []:
        if m.get("role") != "user":
            continue
        c = m.get("content")
        if isinstance(c, list):
            c = "\n".join(str(p.get("text", "")) for p in c if isinstance(p, dict))
        return str(c or "").strip()
    return ""


def starting_repo(case: dict, final: dict[str, str]) -> dict[str, str] | None:
    """Undo the case's file.edit calls, last first. None if an edit cannot be undone."""
    edits = [tc for m in case.get("messages") or [] for tc in (m.get("tool_calls") or []) if tc.get("name") == "file.edit"]
    if not edits:
        return None
    state = dict(final)
    for tc in reversed(edits):
        a = tc.get("arguments") or {}
        path = str(a.get("path") or "").replace("\\", "/").strip()
        while path.startswith("./"):
            path = path[2:]
        target, repl = str(a.get("target") or ""), str(a.get("replacement") or "")
        cur = state.get(path)
        if cur is None or not repl or cur.count(repl) != 1:
            return None
        state[path] = cur.replace(repl, target, 1)
    return state


def convert_case(case: dict, final: dict[str, str], archive: str, python: str) -> tuple[TaskPackage | None, str]:
    """Returns (package, "") or (None, reason)."""
    cid = str(case.get("case_id") or "")
    tests = sorted(p for p in final if _is_test(p))
    if not tests:
        return None, "no test file"
    start = starting_repo(case, final)
    if start is None:
        return None, "file.edit calls cannot be undone"
    if any(start[t] != final[t] for t in tests):
        return None, "the fix edits a test file"
    lang = case.get("language")
    if lang not in STATEMENT_LANGUAGES:
        return None, f"unsupported language {lang!r}"
    statement = _statement(case)
    before = run_tests(start, tests, python, TIMEOUT_SEC)
    after = run_tests(final, tests, python, TIMEOUT_SEC)
    if before.status != "ok" or after.status != "ok":
        return None, f"sandbox run {before.status}/{after.status}"
    if after.module_errors or any(v != "pass" for v in after.results.values()) or not after.results:
        return None, "stored fix does not pass its own tests"
    f2p = sorted(t for t, v in after.results.items() if before.results.get(t) != "pass")
    p2p = sorted(t for t, v in after.results.items() if before.results.get(t) == "pass")
    if not f2p:
        return None, "tests already pass before the fix"
    repo = {k: v for k, v in start.items() if k not in tests}
    difficulty = str(case.get("difficulty") or "").lower()
    spec = {
        "format": FORMAT,
        "task_id": f"ct-r12-{_slug(archive)}-{_slug(cid)}"[:81],
        "kind": "bugfix",
        "language": "python",
        "runtime": {"python": DEFAULT_PYTHON, "image": None, "network": False},
        "statement": statement,
        "statement_language": lang,
        "grader": {"runner": "python-unittest", "fail_to_pass": f2p, "pass_to_pass": p2p, "timeout_sec": TIMEOUT_SEC},
        "protected_paths": [],
        "provenance": {"origin": "original", "upstream_url": None, "upstream_commit": None, "spdx_licence": None,
                       "source_ref": f"r12:{archive}/{cid}"},
        "difficulty_claim": difficulty if difficulty in ("easy", "medium", "hard") else "medium",
    }
    trajectory = "".join(json.dumps(m, ensure_ascii=False) + "\n" for m in case.get("messages") or [])
    pkg = TaskPackage(spec=spec, repo=repo, visible={t: final[t] for t in tests}, hidden={},
                      patch=make_patch(repo, {k: v for k, v in final.items() if k not in tests}), trajectory=trajectory)
    errs = spec_errors(pkg)
    return (None, "; ".join(errs)) if errs else (pkg, "")


def convert_archive(raw: bytes, archive: str, python: str) -> tuple[list[TaskPackage], list[dict]]:
    zf = zipfile.ZipFile(io.BytesIO(raw))
    names = zf.namelist()
    cases_name = next((n for n in names if n.lower() == "cases.jsonl"), None)
    if not cases_name:
        return [], []
    out: list[TaskPackage] = []
    skipped: list[dict] = []
    for line in zf.read(cases_name).decode("utf-8", "replace").splitlines():
        try:
            case = json.loads(line)
        except json.JSONDecodeError:
            continue
        if case.get("task") != "code.debug":
            continue
        cid = str(case.get("case_id") or "")
        prefix = f"programs/{cid}/"
        final = {n[len(prefix):]: zf.read(n).decode("utf-8", "replace").replace("\r\n", "\n")
                 for n in names if n.startswith(prefix) and not n.endswith("/")}
        if not final:
            skipped.append({"archive": archive, "case_id": cid, "reason": "no programs/ files"})
            continue
        pkg, reason = convert_case(case, final, archive, python)
        if pkg is None:
            skipped.append({"archive": archive, "case_id": cid, "reason": reason})
        else:
            out.append(pkg)
    return out, skipped


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Convert R12 code.debug cases into craftly-task/1 packages")
    ap.add_argument("zips", nargs="+")
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    python = find_python(DEFAULT_PYTHON)
    made, skipped = 0, []
    for z in args.zips:
        pkgs, skip = convert_archive(Path(z).read_bytes(), Path(z).stem, python)
        skipped += skip
        for pkg in pkgs:
            (out_dir / f"{pkg.spec['task_id']}.zip").write_bytes(build_package_zip(pkg))
            made += 1
    (out_dir / "skipped.json").write_text(json.dumps(skipped, indent=1), encoding="utf-8")
    print(json.dumps({"converted": made, "skipped": len(skipped)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
