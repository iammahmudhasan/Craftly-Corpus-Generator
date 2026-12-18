"""Local author check for craftly-task/1 packages (ADR 0014, phase 2).

Runs the same checks as the server (`task_validate.py`) on your own package and prints
each one with a plain-language fix. The input is a package ZIP or an unpacked package
directory; `--out-zip` writes the directory as a ZIP ready to upload.

On Linux the tests run inside `unshare -rn`, as on the server. macOS has no such sandbox:
pass `--trust-local-code` to run your own package without it. Never use that flag on a
package someone else wrote. V11 (exact duplicate) is only checked by the server.

    python3 -I static-suite/task_check.py ./ct-yourname-0001.zip
    python3 -I static-suite/task_check.py ./ct-yourname-0001/ --out-zip ct-yourname-0001.zip
    python3 -I static-suite/task_check.py ./ct-yourname-0001/ --make-patch ./fixed-repo/

`--make-patch` writes `solution/patch.diff` from `repo/` to the fixed copy of the repo,
in the exact form the validator applies (new and deleted files included).
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from task_diff import make_patch  # noqa: E402
from task_package import TaskPackageError, read_package  # noqa: E402
from task_sandbox import SandboxUnavailable, allow_unisolated, find_python, sandbox_available  # noqa: E402
from task_validate import validate_package  # noqa: E402

HINTS: dict[str, str] = json.loads(Path(__file__).with_name("task_check_hints.json").read_text(encoding="utf-8"))
SKIP_PARTS = {"__pycache__", ".git", ".DS_Store", ".pytest_cache", ".mypy_cache"}
MARK = {"pass": "PASS", "fail": "FAIL", "skip": "skip"}


def zip_directory(root: Path) -> bytes:
    """ZIP an unpacked package directory (deterministic order, no caches or VCS files)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(root.rglob("*")):
            rel = path.relative_to(root)
            if any(part in SKIP_PARTS or part.endswith(".pyc") for part in rel.parts):
                continue
            if path.is_symlink():
                raise TaskPackageError(f"symlinks are not allowed: {rel.as_posix()}")
            if path.is_file():
                info = zipfile.ZipInfo(rel.as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                zf.writestr(info, path.read_bytes())
    return buf.getvalue()


def read_tree(root: Path) -> dict[str, str]:
    files: dict[str, str] = {}
    for path in sorted(root.rglob("*")):
        rel = path.relative_to(root)
        if any(part in SKIP_PARTS or part.endswith(".pyc") for part in rel.parts) or not path.is_file():
            continue
        try:
            files[rel.as_posix()] = path.read_text(encoding="utf-8")
        except UnicodeDecodeError as exc:
            raise TaskPackageError(f"{rel.as_posix()} is not UTF-8 text") from exc
    return files


def write_patch(package_dir: Path, fixed_repo: Path) -> int:
    """Write solution/patch.diff from package_dir/repo to fixed_repo; returns the changed-file count."""
    if not package_dir.is_dir() or not (package_dir / "repo").is_dir():
        raise TaskPackageError("--make-patch needs an unpacked package directory with repo/")
    before, after = read_tree(package_dir / "repo"), read_tree(fixed_repo)
    patch = make_patch(before, after)
    if not patch.strip():
        raise TaskPackageError("the fixed repo is identical to repo/; nothing to patch")
    out = package_dir / "solution" / "patch.diff"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(patch, encoding="utf-8")
    return sum(1 for k in set(before) | set(after) if before.get(k) != after.get(k))


def load_bytes(target: Path) -> bytes:
    if target.is_dir():
        if not (target / "task.json").is_file():
            raise TaskPackageError(f"{target} has no task.json; point at the package root")
        return zip_directory(target)
    return target.read_bytes()


def ensure_python(version: str) -> str | None:
    """Use the exact runtime when installed; otherwise fall back to this interpreter with a warning."""
    try:
        find_python(version)
        return None
    except SandboxUnavailable:
        here = f"{sys.version_info.major}.{sys.version_info.minor}"
        os.environ["CRAFTLY_TASK_PYTHON_" + version.replace(".", "_")] = sys.executable
        return f"Python {version} is not installed; using Python {here}. The server runs {version}."


def format_report(report: dict, warnings: list[str]) -> str:
    lines = [f"task_id: {report.get('task_id', '?')}"]
    if "tier" in report:
        lines.append(
            f"tier {report['tier']} · {report.get('f2p_count', 0)} fail_to_pass · {report.get('p2p_count', 0)} pass_to_pass"
            f" · {report.get('hidden_count', 0)} hidden · {report.get('source_files', 0)} files, {report.get('source_lines', 0)} lines"
        )
    lines += [f"note: {w}" for w in warnings]
    lines.append("")
    for c in report.get("checks", []):
        detail = f" — {c['detail']}" if c.get("detail") else ""
        lines.append(f"  {MARK.get(c['status'], c['status']):4}  {c['id']:3}  {c['name']}{detail}")
        if c["status"] == "fail":
            lines.append(f"              fix: {HINTS.get(c['id'], 'Read the detail above and fix the package.')}")
    outcome = report.get("outcome")
    lines.append("")
    if outcome == "accepted":
        lines.append("RESULT: ready to upload (the server also checks for exact duplicates).")
    elif outcome == "error":
        lines.append("RESULT: could not run the tests here; see the R check.")
    else:
        lines.append("RESULT: needs a fix before upload.")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Check a craftly-task/1 package before upload")
    ap.add_argument("package", help="package .zip or unpacked package directory")
    ap.add_argument("--out-zip", help="write the checked package as a ZIP to this path")
    ap.add_argument("--make-patch", metavar="FIXED_REPO", help="write solution/patch.diff from repo/ to this fixed copy first")
    ap.add_argument("--runs", type=int, default=3, help="repeat runs for the determinism check (default 3)")
    ap.add_argument("--trust-local-code", action="store_true",
                    help="run without the unshare sandbox (macOS); only for a package you wrote yourself")
    ap.add_argument("--json", action="store_true", help="print the raw report as JSON")
    args = ap.parse_args(argv)

    warnings: list[str] = []
    try:
        if args.make_patch:
            changed = write_patch(Path(args.package), Path(args.make_patch))
            warnings.append(f"wrote solution/patch.diff ({changed} file(s) changed)")
        raw = load_bytes(Path(args.package))
    except (OSError, TaskPackageError) as exc:
        print(f"cannot read package: {exc}", file=sys.stderr)
        return 2

    if not sandbox_available():
        if not args.trust_local_code:
            print(
                "This computer has no `unshare -rn` sandbox (macOS, or Linux without user namespaces).\n"
                "If you wrote this package yourself, run again with --trust-local-code.",
                file=sys.stderr,
            )
            return 2
        allow_unisolated()
        warnings.append("running without the sandbox (--trust-local-code)")

    try:
        pkg = read_package(raw)
    except TaskPackageError as exc:
        report = {"outcome": "rejected", "checks": [{"id": "V0", "name": "format and spec", "status": "fail", "detail": str(exc)}]}
    else:
        note = ensure_python(pkg.spec["runtime"]["python"])
        if note:
            warnings.append(note)
        report = validate_package(pkg, max(1, args.runs))

    if args.out_zip and report.get("outcome") != "rejected":
        Path(args.out_zip).write_bytes(raw)
        warnings.append(f"wrote {args.out_zip}")
    print(json.dumps(report, indent=2) if args.json else format_report(report, warnings))
    return {"accepted": 0, "error": 3}.get(report.get("outcome", ""), 1)


if __name__ == "__main__":
    raise SystemExit(main())
