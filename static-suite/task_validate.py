"""Ingest validation of craftly-task/1 packages (ADR 0014 §3).

`validate_package_bytes` returns a report with outcome `accepted`, `rejected` (the package
breaks a rule) or `error` (the runner itself could not run it; retry later).
The report carries ids and counts only, never test or solution source, because the
runner's logs are public.
"""
from __future__ import annotations

import ast
import re
import time

from task_diff import apply_patch, changed_new_lines, patch_paths
from task_grader import listed_tests, run_state
from task_package import (
    TaskPackage,
    TaskPackageError,
    compute_tier,
    content_fingerprint,
    is_protected,
    read_package,
    source_stats,
)
from task_sandbox import RunResult, SandboxUnavailable, find_python

RUNS = 3
HIDDEN_SIMILARITY_MAX = 0.8
VALIDATOR_VERSION = "task-validate/1"

_TOKEN_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*|\d+|\S")


def _check(cid: str, name: str, ok: bool | None, detail: str = "") -> dict:
    return {"id": cid, "name": name, "status": "skip" if ok is None else ("pass" if ok else "fail"), "detail": detail[:500]}


def _outcomes(run: RunResult) -> tuple:
    return (run.status, tuple(sorted(run.results.items())))


def _jaccard(a: str, b: str) -> float:
    sa, sb = set(_TOKEN_RE.findall(a)), set(_TOKEN_RE.findall(b))
    return len(sa & sb) / len(sa | sb) if sa and sb else 0.0


def stub_functions(source: str, lines: set[int]) -> str | None:
    """Replace the body of each innermost function that covers a changed line with
    `return None`. Returns None when no function can be stubbed."""
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return None
    funcs = [
        n for n in ast.walk(tree)
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
        and n.body and n.body[0].lineno > n.lineno
        and any(n.lineno <= ln <= (n.end_lineno or n.lineno) for ln in lines)
    ]
    innermost = [f for f in funcs if not any(g is not f and f.lineno <= g.lineno and (g.end_lineno or 0) <= (f.end_lineno or 0) for g in funcs)]
    if not innermost:
        return None
    out = source.split("\n")
    for f in sorted(innermost, key=lambda n: n.lineno, reverse=True):
        first, last = f.body[0].lineno, f.end_lineno or f.body[-1].lineno
        indent = re.match(r"\s*", out[first - 1]).group(0) or "    "
        out[first - 1:last] = [indent + "return None"]
    return "\n".join(out)


def _run_n(pkg: TaskPackage, state: dict, n: int, python: str) -> list[RunResult]:
    return [run_state(pkg, state, python) for _ in range(n)]


def validate_package(pkg: TaskPackage, runs: int = RUNS) -> dict:
    started = time.monotonic()
    f2p, p2p = listed_tests(pkg)
    checks: list[dict] = [_check("V0", "format and spec", True)]
    report = {
        "validator": VALIDATOR_VERSION,
        "task_id": pkg.spec["task_id"],
        "tier": compute_tier(pkg),
        "fingerprint": content_fingerprint(pkg),
        "f2p_count": len(f2p),
        "p2p_count": len(p2p),
        "hidden_count": len(pkg.hidden),
        "source_files": source_stats(pkg.repo)[0],
        "source_lines": source_stats(pkg.repo)[1],
        "checks": checks,
    }

    def finish(outcome: str) -> dict:
        report["outcome"] = outcome
        report["seconds"] = round(time.monotonic() - started, 3)
        return report

    protected = pkg.protected_paths()
    try:
        touched = patch_paths(pkg.patch)
        solved = apply_patch(pkg.repo, pkg.patch)
    except TaskPackageError as exc:
        checks.append(_check("V3", "reference fix applies to repo/", False, str(exc)))
        return finish("rejected")
    bad = sorted(p for p in touched if is_protected(p, protected))
    checks.append(_check("V4", "fix leaves protected paths alone", not bad, ", ".join(bad[:5])))
    if bad:
        return finish("rejected")

    try:
        python = find_python(pkg.spec["runtime"]["python"])
        before = _run_n(pkg, pkg.repo, runs, python)
        after = _run_n(pkg, solved, runs, python)
    except SandboxUnavailable as exc:
        checks.append(_check("R", "sandbox", False, str(exc)))
        return finish("error")

    def first_bad(rs: list[RunResult], want_pass: list[str], want_fail: list[str]) -> str:
        for i, r in enumerate(rs, 1):
            if r.status != "ok":
                return f"run {i}: {r.status}"
            wrong = [t for t in want_pass if not r.passed(t)] + [t for t in want_fail if r.passed(t)]
            if wrong:
                return f"run {i}: {len(wrong)} test(s) not as expected"
        return ""

    d1 = first_bad(before, [], f2p)
    checks.append(_check("V1", "fail_to_pass tests fail on repo/", not d1, d1))
    d2 = first_bad(before, p2p, [])
    checks.append(_check("V2", "pass_to_pass tests pass on repo/", not d2, d2))
    d3 = first_bad(after, f2p + p2p, [])
    checks.append(_check("V3", "all listed tests pass with the reference fix", not d3, d3))
    stable = len({_outcomes(r) for r in before}) == 1 and len({_outcomes(r) for r in after}) == 1
    checks.append(_check("D", f"identical results over {runs} runs", stable))

    stub_state = dict(solved)
    stubbed = 0
    for path, lines in changed_new_lines(pkg.patch).items():
        if path.endswith(".py") and path in stub_state:
            new = stub_functions(stub_state[path], lines)
            if new is not None:
                stub_state[path] = new
                stubbed += 1
    if stubbed:
        stub_run = run_state(pkg, stub_state, python)
        weak = stub_run.status == "ok" and all(stub_run.passed(t) for t in f2p + p2p)
        checks.append(_check("V5", "tests reject a stubbed-out fix", not weak, f"{stubbed} file(s) stubbed"))
    else:
        checks.append(_check("V5", "tests reject a stubbed-out fix", None, "the fix changes no function body"))

    if pkg.hidden:
        hidden_f2p = [t for t in f2p if t.split("::", 1)[0] in pkg.hidden]
        checks.append(_check("V6", "a fail_to_pass test is hidden", bool(hidden_f2p)))
        worst = max((_jaccard(h, v) for h in pkg.hidden.values() for v in pkg.visible.values()), default=0.0)
        checks.append(_check("V7", "hidden tests differ from visible ones", worst < HIDDEN_SIMILARITY_MAX, f"max similarity {worst:.2f}"))
    else:
        checks.append(_check("V6", "a fail_to_pass test is hidden", None, "no hidden tests: tier A"))
        checks.append(_check("V7", "hidden tests differ from visible ones", None, "no hidden tests"))
    checks.append(_check("V8", "tier from repo size", True, f"tier {report['tier']}"))
    origin = (pkg.spec.get("provenance") or {}).get("origin")
    checks.append(_check("V9", "licence", True, str(origin)))
    checks.append(_check("V11", "exact duplicate", None, "checked by the server against the fingerprint"))
    failed = any(c["status"] == "fail" for c in checks)
    return finish("rejected" if failed else "accepted")


def validate_package_bytes(raw: bytes, runs: int = RUNS) -> dict:
    try:
        pkg = read_package(raw)
    except TaskPackageError as exc:
        return {
            "validator": VALIDATOR_VERSION,
            "outcome": "rejected",
            "checks": [_check("V0", "format and spec", False, str(exc))],
        }
    return validate_package(pkg, runs)
