"""craftly-task/1 coding-task packages: reading, spec rules and unified diffs (ADR 0014).

A package is one ZIP:

    task.json             spec
    repo/                 starting snapshot
    tests/visible/        tests the model may read (overlaid onto the repo root)
    tests/hidden/         grader-only tests (overlaid onto the repo root)
    solution/patch.diff   reference fix against repo/
    trajectory.jsonl      optional solved transcript

This module is the single source of truth for the format rules. The edge function
only checks transport limits; the task runner applies everything here.
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from dataclasses import dataclass, field
from pathlib import PurePosixPath

FORMAT = "craftly-task/1"
SUPPORTED_PYTHON = ("3.11", "3.12", "3.13")
SUPPORTED_RUNNERS = ("python-unittest",)
KINDS = ("bugfix", "feature", "refactor", "test-writing")
ORIGINS = ("original", "open-source")
DIFFICULTY_CLAIMS = ("easy", "medium", "hard")
STATEMENT_LANGUAGES = ("en", "bn", "mixed")
SPDX_ALLOWED = ("MIT", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "ISC", "PSF-2.0")

TASK_ID_RE = re.compile(r"^ct-[a-z0-9][a-z0-9-]{2,78}$")
TEST_ID_RE = re.compile(r"^([A-Za-z0-9_./-]+\.py)::([A-Za-z_][A-Za-z0-9_]*)::([A-Za-z_][A-Za-z0-9_]*)$")
SAFE_PART_RE = re.compile(r"^[A-Za-z0-9_.@+-]+$")

MAX_ZIP_BYTES = 5 * 1024 * 1024
MAX_TOTAL_BYTES = 20 * 1024 * 1024
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_FILES = 2000
MAX_STATEMENT_CHARS = 20000
TIMEOUT_RANGE = (10, 600)

# Tier floors (ADR 0014 §5). Tier is computed, never claimed.
TIER_B_MIN_FILES = 5
TIER_B_MIN_LINES = 300
TIER_C_MIN_LINES = 2000


class TaskPackageError(ValueError):
    """The package breaks a format rule; the message is safe to show the uploader."""


@dataclass
class TaskPackage:
    spec: dict
    repo: dict[str, str]
    visible: dict[str, str]
    hidden: dict[str, str]
    patch: str
    trajectory: str | None = None
    extra: dict[str, str] = field(default_factory=dict)

    @property
    def tests(self) -> dict[str, str]:
        return {**self.visible, **self.hidden}

    def protected_paths(self) -> list[str]:
        declared = [str(p).strip("/") for p in self.spec.get("protected_paths") or []]
        return sorted(set(self.tests) | {p for p in declared if p})


def safe_path(name: str) -> str:
    if not name or name.startswith("/") or "\\" in name or "\x00" in name:
        raise TaskPackageError(f"unsafe path in package: {name!r}")
    parts = PurePosixPath(name).parts
    if any(p in ("", ".", "..") or not SAFE_PART_RE.match(p) for p in parts):
        raise TaskPackageError(f"unsafe path in package: {name!r}")
    if ".git" in parts or "__pycache__" in parts:
        raise TaskPackageError(f"package must not contain {name!r}")
    return "/".join(parts)


def is_protected(path: str, protected: list[str]) -> bool:
    return any(path == p or path.startswith(p.rstrip("/") + "/") for p in protected)


def read_package(raw: bytes) -> TaskPackage:
    """Parse and check a package ZIP. Raises TaskPackageError on any rule break."""
    if not raw or len(raw) > MAX_ZIP_BYTES:
        raise TaskPackageError(f"package ZIP must be 1..{MAX_ZIP_BYTES} bytes")
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw))
        infos = zf.infolist()
    except (zipfile.BadZipFile, OSError) as exc:
        raise TaskPackageError(f"not a readable ZIP: {exc}") from exc
    files = [i for i in infos if not i.is_dir()]
    if len(files) > MAX_FILES:
        raise TaskPackageError(f"package has {len(files)} files (max {MAX_FILES})")
    total = 0
    texts: dict[str, str] = {}
    for info in files:
        name = safe_path(info.filename)
        if (info.external_attr >> 16) & 0o170000 == 0o120000:
            raise TaskPackageError(f"symlinks are not allowed: {name}")
        if info.file_size > MAX_FILE_BYTES:
            raise TaskPackageError(f"{name} is larger than {MAX_FILE_BYTES} bytes")
        total += info.file_size
        if total > MAX_TOTAL_BYTES:
            raise TaskPackageError(f"package expands past {MAX_TOTAL_BYTES} bytes")
        if name in texts:
            raise TaskPackageError(f"duplicate entry: {name}")
        data = zf.read(info)
        if len(data) != info.file_size:
            raise TaskPackageError(f"size mismatch for {name}")
        try:
            texts[name] = data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise TaskPackageError(f"{name} is not UTF-8 text") from exc

    if "task.json" not in texts:
        raise TaskPackageError("task.json is missing")
    try:
        spec = json.loads(texts.pop("task.json"))
    except json.JSONDecodeError as exc:
        raise TaskPackageError(f"task.json is not valid JSON: {exc}") from exc
    if not isinstance(spec, dict):
        raise TaskPackageError("task.json must be a JSON object")
    patch = texts.pop("solution/patch.diff", None)
    if patch is None:
        raise TaskPackageError("solution/patch.diff is missing")
    trajectory = texts.pop("trajectory.jsonl", None)

    repo: dict[str, str] = {}
    visible: dict[str, str] = {}
    hidden: dict[str, str] = {}
    for name, text in texts.items():
        for prefix, bucket in (("repo/", repo), ("tests/visible/", visible), ("tests/hidden/", hidden)):
            if name.startswith(prefix):
                bucket[name[len(prefix):]] = text.replace("\r\n", "\n")
                break
        else:
            raise TaskPackageError(f"unexpected entry outside the layout: {name}")
    if not repo:
        raise TaskPackageError("repo/ is empty")
    clash = (set(visible) & set(hidden)) | ((set(visible) | set(hidden)) & set(repo))
    if clash:
        raise TaskPackageError(f"test paths collide with each other or with repo files: {sorted(clash)[:5]}")
    pkg = TaskPackage(spec=spec, repo=repo, visible=visible, hidden=hidden, patch=patch.replace("\r\n", "\n"), trajectory=trajectory)
    errors = spec_errors(pkg)
    if errors:
        raise TaskPackageError("; ".join(errors))
    return pkg


def spec_errors(pkg: TaskPackage) -> list[str]:
    s = pkg.spec
    errs: list[str] = []

    def need(cond: bool, msg: str) -> None:
        if not cond:
            errs.append(msg)

    need(s.get("format") == FORMAT, f"format must be {FORMAT!r}")
    need(isinstance(s.get("task_id"), str) and bool(TASK_ID_RE.match(s["task_id"])), "task_id must match ct-<lowercase-id>")
    need(s.get("kind") in KINDS, f"kind must be one of {KINDS}")
    need(s.get("language") == "python", "language must be 'python'")
    rt = s.get("runtime") if isinstance(s.get("runtime"), dict) else {}
    need(rt.get("python") in SUPPORTED_PYTHON, f"runtime.python must be one of {SUPPORTED_PYTHON}")
    need(rt.get("network") is False, "runtime.network must be false")
    need(rt.get("image") is None, "runtime.image is not supported yet (must be null)")
    st = s.get("statement")
    need(isinstance(st, str) and 20 <= len(st.strip()) <= MAX_STATEMENT_CHARS, "statement must be 20..20000 characters")
    need(s.get("statement_language") in STATEMENT_LANGUAGES, f"statement_language must be one of {STATEMENT_LANGUAGES}")
    need(s.get("difficulty_claim") in DIFFICULTY_CLAIMS, f"difficulty_claim must be one of {DIFFICULTY_CLAIMS}")

    g = s.get("grader") if isinstance(s.get("grader"), dict) else {}
    need(g.get("runner") in SUPPORTED_RUNNERS, f"grader.runner must be one of {SUPPORTED_RUNNERS}")
    t = g.get("timeout_sec")
    need(isinstance(t, int) and TIMEOUT_RANGE[0] <= t <= TIMEOUT_RANGE[1], f"grader.timeout_sec must be an integer in {TIMEOUT_RANGE}")
    f2p, p2p = g.get("fail_to_pass"), g.get("pass_to_pass")
    need(isinstance(f2p, list) and len(f2p) > 0, "grader.fail_to_pass must list at least one test")
    need(isinstance(p2p, list), "grader.pass_to_pass must be a list")
    ids = [x for x in (f2p or []) + (p2p or []) if isinstance(x, str)] if isinstance(f2p, list) and isinstance(p2p, list) else []
    if isinstance(f2p, list) and isinstance(p2p, list):
        need(len(ids) == len(f2p) + len(p2p), "test ids must be strings")
        need(len(set(ids)) == len(ids), "a test id is listed twice")
        for tid in ids:
            m = TEST_ID_RE.match(tid)
            if not m:
                errs.append(f"bad test id {tid!r} (want path.py::Class::method)")
            elif m.group(1) not in pkg.tests:
                errs.append(f"test id {tid!r} names a file not in tests/visible or tests/hidden")

    pp = s.get("protected_paths", [])
    need(isinstance(pp, list) and all(isinstance(p, str) for p in pp), "protected_paths must be a list of paths")

    prov = s.get("provenance") if isinstance(s.get("provenance"), dict) else {}
    origin = prov.get("origin")
    need(origin in ORIGINS, f"provenance.origin must be one of {ORIGINS}")
    if origin == "open-source":
        need(prov.get("spdx_licence") in SPDX_ALLOWED, f"provenance.spdx_licence must be one of {SPDX_ALLOWED}")
        need(isinstance(prov.get("upstream_url"), str) and prov["upstream_url"].startswith("https://"), "provenance.upstream_url must be an https URL")
        need(isinstance(prov.get("upstream_commit"), str) and bool(re.fullmatch(r"[0-9a-f]{40}", prov["upstream_commit"])), "provenance.upstream_commit must be a 40-hex commit id")
    return errs


def test_file_of(test_id: str) -> str:
    return test_id.split("::", 1)[0]


def source_stats(repo: dict[str, str]) -> tuple[int, int]:
    py = [v for k, v in repo.items() if k.endswith(".py")]
    return len(py), sum(len([ln for ln in v.splitlines() if ln.strip()]) for v in py)


def compute_tier(pkg: TaskPackage) -> str:
    """A: no hidden tests or below the B floor; B: hidden tests and a module-sized repo; C: real repo."""
    files, lines = source_stats(pkg.repo)
    if not pkg.hidden:
        return "A"
    prov = pkg.spec.get("provenance") or {}
    if prov.get("origin") == "open-source" and lines >= TIER_C_MIN_LINES:
        return "C"
    if files >= TIER_B_MIN_FILES and lines >= TIER_B_MIN_LINES:
        return "B"
    return "A"


def _norm(text: str) -> str:
    return "\n".join(line.rstrip() for line in text.replace("\r\n", "\n").strip().splitlines())


def content_fingerprint(pkg: TaskPackage) -> str:
    """Exact-duplicate key over code, tests and fix (not the statement or task_id)."""
    h = hashlib.sha256()
    for section, files in (("repo", pkg.repo), ("visible", pkg.visible), ("hidden", pkg.hidden)):
        for path in sorted(files):
            h.update(f"{section}\0{path}\0{_norm(files[path])}\0".encode())
    h.update(_norm(pkg.patch).encode())
    return h.hexdigest()


def build_package_zip(pkg: TaskPackage) -> bytes:
    """Write a TaskPackage back to ZIP bytes (deterministic order and timestamps)."""
    buf = io.BytesIO()
    entries: list[tuple[str, str]] = [("task.json", json.dumps(pkg.spec, ensure_ascii=False, indent=2) + "\n")]
    entries += [(f"repo/{k}", v) for k, v in sorted(pkg.repo.items())]
    entries += [(f"tests/visible/{k}", v) for k, v in sorted(pkg.visible.items())]
    entries += [(f"tests/hidden/{k}", v) for k, v in sorted(pkg.hidden.items())]
    entries.append(("solution/patch.diff", pkg.patch))
    if pkg.trajectory is not None:
        entries.append(("trajectory.jsonl", pkg.trajectory))
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, text in entries:
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, text.encode("utf-8"))
    return buf.getvalue()
