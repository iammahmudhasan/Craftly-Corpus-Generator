"""Coding-task runner: claim queued craftly-task/1 packages, validate, report (ADR 0014 §3).

    python -I static-suite/task_runner.py --endpoint https://<ref>.supabase.co/functions/v1/corpus-upload

Auth, in order:
  1. GitHub Actions OIDC (ACTIONS_ID_TOKEN_REQUEST_URL is set): a fresh ID token with
     audience craftly-task-runner for every request;
  2. CRAFTLY_TASK_RUNNER_TOKEN, an admin CLI key;
  3. none (an outbound proxy that adds the key).

The log names task ids, outcomes and failing check ids only. It never prints package
contents, because the workflow logs of this repository are public.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from task_sandbox import SandboxUnavailable, sandbox_available  # noqa: E402
from task_validate import VALIDATOR_VERSION, validate_package_bytes  # noqa: E402

AUDIENCE = "craftly-task-runner"
HTTP_TIMEOUT = 60


def _bearer() -> str | None:
    req_url = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL")
    req_token = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if req_url and req_token:
        sep = "&" if "?" in req_url else "?"
        r = urllib.request.Request(f"{req_url}{sep}audience={urllib.parse.quote(AUDIENCE)}", headers={"Authorization": f"bearer {req_token}"})
        with urllib.request.urlopen(r, timeout=HTTP_TIMEOUT) as resp:
            return json.loads(resp.read())["value"]
    return os.environ.get("CRAFTLY_TASK_RUNNER_TOKEN") or None


def _post(endpoint: str, action: str, body: dict) -> dict:
    headers = {"Content-Type": "application/json"}
    token = _bearer()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{endpoint}?action={action}", data=json.dumps(body).encode(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        detail = exc.read()[:300].decode("utf-8", "replace")
        raise RuntimeError(f"{action} failed: HTTP {exc.code} {detail}") from None


def _download(url: str, max_bytes: int = 6 * 1024 * 1024) -> bytes:
    with urllib.request.urlopen(url, timeout=HTTP_TIMEOUT) as resp:
        data = resp.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise RuntimeError("package larger than allowed")
    return data


def _summary(report: dict) -> str:
    failed = [c["id"] for c in report.get("checks", []) if c.get("status") == "fail"]
    tier = report.get("tier", "-")
    return f"{report.get('outcome')} tier={tier} failed={','.join(failed) or '-'} {report.get('seconds', 0)}s"


def process(endpoint: str, task: dict, runs: int) -> str:
    runner = {"version": VALIDATOR_VERSION, "python": platform.python_version()}
    try:
        raw = _download(task["url"])
        if hashlib.sha256(raw).hexdigest() != task["package_sha256"]:
            raise RuntimeError("downloaded package does not match its recorded SHA-256")
        report = validate_package_bytes(raw, runs=runs)
    except SandboxUnavailable:
        raise
    except Exception as exc:  # infrastructure failure: report error so the task is retried
        report = {
            "validator": VALIDATOR_VERSION,
            "outcome": "error",
            "checks": [{"id": "R", "name": "runner", "status": "fail", "detail": f"{type(exc).__name__}: {str(exc)[:200]}"}],
        }
    if report.get("outcome") in ("accepted", "rejected") and report.get("task_id") not in (None, task["task_id"]):
        report = {
            "validator": VALIDATOR_VERSION,
            "outcome": "rejected",
            "checks": [{"id": "V0", "name": "format and spec", "status": "fail", "detail": "task.json task_id differs from the uploaded task"}],
        }
    result = _post(endpoint, "task_queue_report", {"task_id": task["task_id"], "claim_token": task["claim_token"], "report": report, "runner": runner})
    return f"{task['task_id']}: {_summary(report)} -> {result.get('status')}"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--endpoint", required=True)
    ap.add_argument("--batch", type=int, default=10)
    ap.add_argument("--max-tasks", type=int, default=500)
    ap.add_argument("--time-budget", type=int, default=1500, help="seconds; stop claiming after this")
    ap.add_argument("--runs", type=int, default=3)
    args = ap.parse_args(argv)

    if not sandbox_available():
        print("sandbox unavailable (unshare -rn); refusing to validate", file=sys.stderr)
        return 2
    started = time.monotonic()
    done = 0
    counts: dict[str, int] = {}
    while done < args.max_tasks and time.monotonic() - started < args.time_budget:
        claimed = _post(args.endpoint, "task_queue_claim", {"limit": min(args.batch, args.max_tasks - done)}).get("tasks", [])
        if not claimed:
            break
        for task in claimed:
            try:
                line = process(args.endpoint, task, args.runs)
            except SandboxUnavailable as exc:
                print(f"sandbox failed: {exc}", file=sys.stderr)
                return 2
            print(line, flush=True)
            status = line.rsplit("-> ", 1)[-1]
            counts[status] = counts.get(status, 0) + 1
            done += 1
    print(json.dumps({"processed": done, "by_status": counts, "seconds": round(time.monotonic() - started, 1)}))
    custody(args.endpoint, started, args.time_budget)
    return 0


def custody(endpoint: str, started: float, budget: int) -> None:
    """Ask the server to split accepted packages (hidden tests to private storage). Counts only."""
    totals: dict[str, int] = {}
    while time.monotonic() - started < budget:
        try:
            out = _post(endpoint, "task_custody_sweep", {"limit": 10})
        except Exception as exc:  # the next run retries; validation already succeeded
            print(f"custody sweep failed: {type(exc).__name__}", file=sys.stderr)
            break
        for k, v in (out.get("by_result") or {}).items():
            totals[k] = totals.get(k, 0) + int(v)
        if not out.get("processed") or set(out.get("by_result") or {}) - {"split", "nothing_private"}:
            break
    print(json.dumps({"custody": totals}))


if __name__ == "__main__":
    sys.exit(main())
