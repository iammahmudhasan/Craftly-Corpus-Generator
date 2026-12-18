"""Offline sandbox that runs a package's unittest files and reports each test (ADR 0014 §2).

Every run happens in a fresh temp workspace, inside `unshare -rn` (no network),
with CPU, memory, file-size and wall-clock limits. Code is never run without that
isolation: if `unshare` is unavailable, `SandboxUnavailable` is raised. The one exception
is `allow_unisolated()`, which only the local author check (`task_check.py
--trust-local-code`) calls, so authors on macOS can run their own package.

Per-test outcomes come from a harness that reports through a nonce it read from stdin
before any task code was imported, and that checks `unittest.TestCase` was not
monkeypatched during the run. Candidate code shares the harness process, so this is a
deterrent, not a proof; out-of-process reporting is phase 2 work.
"""
from __future__ import annotations

import glob
import json
import os
import resource
import secrets
import shutil
import signal
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

HARNESS = r'''
import io, json, os, sys, unittest
nonce = sys.stdin.readline().strip()
ws, out_path, files = sys.argv[1], sys.argv[2], sys.argv[3:]
fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
guard = {k: id(v) for k, v in vars(unittest.TestCase).items()}
guard_result = {k: id(v) for k, v in vars(unittest.TestResult).items()}
results, module_errors = {}, {}

class Recorder(unittest.TestResult):
    def _id(self, test):
        parts = test.id().split(".")
        return ".".join(parts[:-2]), parts[-2], parts[-1]
    def _put(self, test, outcome):
        mod, cls, meth = self._id(test)
        rel = mod_to_file.get(mod)
        if rel is not None:
            key = rel + "::" + cls + "::" + meth
            if results.get(key) not in ("fail", "error"):
                results[key] = outcome
    def addSuccess(self, test): self._put(test, "pass")
    def addFailure(self, test, err): self._put(test, "fail")
    def addError(self, test, err): self._put(test, "error")
    def addSkip(self, test, reason): self._put(test, "skip")
    def addExpectedFailure(self, test, err): self._put(test, "fail")
    def addUnexpectedSuccess(self, test): self._put(test, "fail")
    def addSubTest(self, test, subtest, err):
        if err is not None:
            self._put(test, "fail")

sys.path.insert(0, ws)
os.chdir(ws)
mod_to_file = {}
suite = unittest.TestSuite()
loader = unittest.TestLoader()
for rel in files:
    mod = rel[:-3].replace("/", ".")
    mod_to_file[mod] = rel
    try:
        loaded = loader.loadTestsFromName(mod)
    except BaseException as exc:
        module_errors[rel] = type(exc).__name__ + ": " + str(exc)[:300]
        continue
    if loader.errors:
        module_errors[rel] = loader.errors[-1].strip().splitlines()[-1][:300]
        loader.errors.clear()
        continue
    suite.addTest(loaded)

def flat(s):
    for t in s:
        if isinstance(t, unittest.TestSuite):
            yield from flat(t)
        else:
            yield t
for t in flat(suite):
    if type(t).__name__ == "_FailedTest":
        mod = t.id().split(".")[-1]
        rel = mod_to_file.get(mod)
        if rel:
            module_errors[rel] = "import failed"
rec = Recorder()
try:
    suite.run(rec)
except BaseException as exc:
    module_errors["<run>"] = type(exc).__name__ + ": " + str(exc)[:300]
tampered = (
    {k: id(v) for k, v in vars(unittest.TestCase).items()} != guard
    or {k: id(v) for k, v in vars(unittest.TestResult).items()} != guard_result
)
payload = json.dumps({"nonce": nonce, "results": results, "module_errors": module_errors, "tampered": tampered})
os.lseek(fd, 0, 0)
os.ftruncate(fd, 0)
os.write(fd, payload.encode())
os.fsync(fd)
os._exit(0)
'''

MEMORY_BYTES = 2 * 1024 * 1024 * 1024
FILE_BYTES = 64 * 1024 * 1024
OUTPUT_TAIL = 2000


class SandboxUnavailable(RuntimeError):
    pass


@dataclass
class RunResult:
    status: str  # ok | timeout | crashed | tampered
    results: dict[str, str] = field(default_factory=dict)
    module_errors: dict[str, str] = field(default_factory=dict)
    output_tail: str = ""
    seconds: float = 0.0

    def passed(self, test_id: str) -> bool:
        return self.status == "ok" and self.results.get(test_id) == "pass"


_SANDBOX_OK: bool | None = None
_UNISOLATED = False


def allow_unisolated() -> None:
    """Local checks only: let an author run their own package without `unshare` (macOS, WSL
    without user namespaces). The server runner never calls this, and CRAFTLY_REQUIRE_SANDBOX=1
    refuses it."""
    global _UNISOLATED
    if os.environ.get("CRAFTLY_REQUIRE_SANDBOX") == "1":
        raise SandboxUnavailable("CRAFTLY_REQUIRE_SANDBOX=1 forbids running task code without the sandbox")
    _UNISOLATED = True


def sandbox_available() -> bool:
    global _SANDBOX_OK
    if _SANDBOX_OK is None:
        try:
            r = subprocess.run(["unshare", "-rn", "true"], capture_output=True, timeout=10)
            _SANDBOX_OK = r.returncode == 0
        except (OSError, subprocess.TimeoutExpired):
            _SANDBOX_OK = False
    return _SANDBOX_OK


def find_python(version: str) -> str:
    """Interpreter for `3.x`: CRAFTLY_TASK_PYTHON_3_x, then pythonX.Y on PATH, then uv installs."""
    env = os.environ.get("CRAFTLY_TASK_PYTHON_" + version.replace(".", "_"))
    candidates = [env] if env else []
    found = shutil.which(f"python{version}")
    if found:
        candidates.append(found)
    candidates += sorted(glob.glob(os.path.expanduser(f"~/.local/share/uv/python/cpython-{version}*/bin/python{version}")))
    for c in candidates:
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    raise SandboxUnavailable(f"no Python {version} interpreter found")


def _limits(cpu_seconds: int):
    strict = not _UNISOLATED

    def apply() -> None:
        for kind, value in (
            (resource.RLIMIT_CPU, cpu_seconds),
            (resource.RLIMIT_AS, MEMORY_BYTES),
            (resource.RLIMIT_FSIZE, FILE_BYTES),
            (resource.RLIMIT_NOFILE, 256),
            (resource.RLIMIT_CORE, 0),
        ):
            try:
                resource.setrlimit(kind, (value, value))
            except (ValueError, OSError):
                if strict:  # macOS refuses some limits; only a local check may skip them
                    raise
    return apply


def run_tests(files: dict[str, str], test_files: list[str], python: str, timeout_sec: int) -> RunResult:
    """Write `files` into a fresh workspace and run `test_files` there, offline."""
    isolated = sandbox_available()
    if not isolated and not _UNISOLATED:
        raise SandboxUnavailable("unshare -rn is not available; refusing to run task code unisolated")
    import time

    with tempfile.TemporaryDirectory(prefix="craftly-task-") as root:
        ws = Path(root, "ws")
        tmp = Path(root, "tmp")
        ctl = Path(root, "ctl")
        for d in (ws, tmp, ctl):
            d.mkdir()
        for rel, text in files.items():
            p = ws / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, encoding="utf-8")
        harness = ctl / "harness.py"
        harness.write_text(HARNESS, encoding="utf-8")
        out = ctl / "out.json"
        nonce = secrets.token_hex(16)
        env = {
            "PATH": "/usr/bin:/bin",
            "HOME": str(ws),
            "TMPDIR": str(tmp),
            "LANG": "C.UTF-8",
            "PYTHONHASHSEED": "0",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        cmd = (["unshare", "-rn"] if isolated else []) + [python, "-I", "-X", "utf8", str(harness), str(ws), str(out), *sorted(test_files)]
        started = time.monotonic()
        proc = subprocess.Popen(
            cmd, cwd=ws, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            preexec_fn=_limits(timeout_sec + 5), start_new_session=True,
        )
        try:
            output, _ = proc.communicate(nonce.encode() + b"\n", timeout=timeout_sec)
            status = "ok"
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            output, _ = proc.communicate()
            status = "timeout"
        else:
            try:
                os.killpg(proc.pid, signal.SIGKILL)  # stray children
            except ProcessLookupError:
                pass
        seconds = round(time.monotonic() - started, 3)
        tail = output.decode("utf-8", "replace")[-OUTPUT_TAIL:]
        if status != "ok":
            return RunResult(status, output_tail=tail, seconds=seconds)
        try:
            data = json.loads(out.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return RunResult("crashed", output_tail=tail, seconds=seconds)
        if data.get("nonce") != nonce:
            return RunResult("tampered", output_tail=tail, seconds=seconds)
        if data.get("tampered"):
            return RunResult("tampered", output_tail=tail, seconds=seconds)
        return RunResult(
            "ok",
            results={str(k): str(v) for k, v in (data.get("results") or {}).items()},
            module_errors={str(k): str(v) for k, v in (data.get("module_errors") or {}).items()},
            output_tail=tail,
            seconds=seconds,
        )
