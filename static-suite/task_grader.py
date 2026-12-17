"""0/1 grader for craftly-task/1 packages (ADR 0014 §2).

reward = 1 only if every fail_to_pass test and every pass_to_pass test passes after
protected paths are restored and the hidden tests are overlaid. Otherwise 0.
"""
from __future__ import annotations

from task_diff import apply_patch
from task_package import TaskPackage, TaskPackageError, is_protected
from task_sandbox import RunResult, find_python, run_tests


def listed_tests(pkg: TaskPackage) -> tuple[list[str], list[str]]:
    g = pkg.spec["grader"]
    return list(g["fail_to_pass"]), list(g["pass_to_pass"])


def workspace_files(pkg: TaskPackage, state: dict[str, str | None]) -> dict[str, str]:
    """Candidate repo state with every protected path dropped, then the package's tests overlaid."""
    protected = pkg.protected_paths()
    files = {k: v for k, v in state.items() if v is not None and not is_protected(k, protected)}
    files.update(pkg.tests)
    return files


def run_state(pkg: TaskPackage, state: dict[str, str | None], python: str | None = None) -> RunResult:
    py = python or find_python(pkg.spec["runtime"]["python"])
    return run_tests(workspace_files(pkg, state), sorted(pkg.tests), py, int(pkg.spec["grader"]["timeout_sec"]))


def score(pkg: TaskPackage, run: RunResult) -> dict:
    f2p, p2p = listed_tests(pkg)
    failing = [t for t in f2p + p2p if not run.passed(t)]
    hidden_files = set(pkg.hidden)
    return {
        "reward": 1.0 if not failing and run.status == "ok" else 0.0,
        "passed": not failing and run.status == "ok",
        "status": run.status,
        "failing": failing,
        "failing_hidden": sum(1 for t in failing if t.split("::", 1)[0] in hidden_files),
        "seconds": run.seconds,
    }


def grade(
    pkg: TaskPackage,
    *,
    candidate_files: dict[str, str | None] | None = None,
    candidate_patch: str | None = None,
    python: str | None = None,
) -> dict:
    """Score one rollout. Give either the files the candidate changed (None deletes a file)
    or a unified diff against repo/. Giving neither grades the untouched starting repo."""
    state: dict[str, str | None] = dict(pkg.repo)
    if candidate_patch is not None:
        try:
            state = dict(apply_patch(pkg.repo, candidate_patch))
        except TaskPackageError as exc:
            return {"reward": 0.0, "passed": False, "status": "patch_failed", "failing": [], "failing_hidden": 0, "detail": str(exc)}
    elif candidate_files is not None:
        state.update(candidate_files)
    return score(pkg, run_state(pkg, state, python))
