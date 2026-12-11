"""Real isolated repository sandbox & live trajectory recorder for r12.1-zip/1 code.debug cases."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile
import unicodedata

_BLOCKED_CMD_RE = re.compile(
    r"(?:^|[;&|\s])(?:rm\s+-rf\s+/|curl\b|wget\b|nc\b|ssh\b|scp\b|mkfs\b|dd\s+if=|shutdown\b|reboot\b)",
    re.I,
)
_SKIP_DIRS = {"__pycache__", ".git", ".pytest_cache", ".mypy_cache"}

SANDBOX_CUSTOM_TOOLS = {
    "repo.search": {"query": "string", "path": "string"},
    "file.read": {"path": "string", "start_line": "integer", "end_line": "integer"},
    "file.edit": {"path": "string", "target": "string", "replacement": "string"},
    "shell.run": {"command": "string"},
}


def _norm_rel(path_str: str) -> str:
    clean = path_str.replace("\\", "/").strip().lstrip("./")
    if not clean or clean.startswith("/") or ".." in Path(clean).parts:
        raise ValueError(f"Invalid relative sandbox path: {path_str!r}")
    return clean


def _norm_nfc_lf(text: str) -> str:
    return unicodedata.normalize("NFC", text.replace("\r\n", "\n").replace("\r", "\n"))


class RepoSandbox:
    """Executes real repo.search, file.read, file.edit, and shell.run inside a temp workspace."""

    def __init__(
        self,
        case_id: str,
        initial_files: dict[str, bytes | str],
        *,
        system_prompt: str | None = None,
        timeout_sec: int = 10,
    ) -> None:
        self.case_id = case_id
        self.timeout_sec = timeout_sec
        self._tmpdir = tempfile.TemporaryDirectory(prefix=f"craftly_repo_{case_id}_")
        self.root = Path(self._tmpdir.name).resolve()
        self._initial_files: dict[str, bytes] = {}
        self._call_counter = 0
        self.messages: list[dict] = []
        if system_prompt:
            self.messages.append({"role": "system", "content": _norm_nfc_lf(system_prompt)})

        for rel, raw in initial_files.items():
            norm_rel = _norm_rel(rel)
            data = _norm_nfc_lf(raw).encode("utf-8") if isinstance(raw, str) else raw
            self._initial_files[norm_rel] = data
            dest = self.root / norm_rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)

    def close(self) -> None:
        self._tmpdir.cleanup()

    def __enter__(self) -> "RepoSandbox":
        return self

    def __exit__(self, *_args) -> None:
        self.close()

    def add_user_message(self, content: str) -> None:
        self.messages.append({"role": "user", "content": _norm_nfc_lf(content)})

    def add_final_assistant_message(self, content: str) -> None:
        self.messages.append({"role": "assistant", "content": _norm_nfc_lf(content)})

    def _next_id(self, prefix: str) -> str:
        self._call_counter += 1
        return f"{prefix}{self._call_counter}"

    def _record_turn(self, name: str, arguments: dict, output: str, reasoning: str) -> str:
        tc_id = self._next_id("t")
        norm_out = _norm_nfc_lf(output)
        self.messages.append({
            "role": "assistant",
            "content": _norm_nfc_lf(reasoning),
            "tool_calls": [{"id": tc_id, "name": name, "arguments": arguments}],
        })
        self.messages.append({
            "role": "tool",
            "tool_call_id": tc_id,
            "content": norm_out,
        })
        return norm_out

    def repo_search(self, query: str, path: str = ".", *, reasoning: str = "") -> str:
        """Search files inside the sandbox for literal or regex query lines."""
        base_rel = "." if path.strip() in ("", ".") else _norm_rel(path)
        search_root = (self.root / base_rel).resolve()
        hits: list[str] = []
        if search_root.exists():
            targets = [search_root] if search_root.is_file() else sorted(search_root.rglob("*"))
            for fp in targets:
                if not fp.is_file() or any(part in _SKIP_DIRS for part in fp.parts):
                    continue
                try:
                    lines = fp.read_text(encoding="utf-8").splitlines()
                except UnicodeDecodeError:
                    continue
                rel = fp.relative_to(self.root).as_posix()
                for idx, ln in enumerate(lines, start=1):
                    if query in ln:
                        hits.append(f"{rel}:{idx}: {ln}")
                        if len(hits) >= 40:
                            break
                if len(hits) >= 40:
                    break
        out = "\n".join(hits) if hits else f"No matches for {query!r} under {base_rel}"
        return self._record_turn("repo.search", {"query": query, "path": path}, out, reasoning)

    def file_read(
        self,
        path: str,
        *,
        start_line: int = 1,
        end_line: int = 120,
        reasoning: str = "",
    ) -> str:
        """Read numbered lines directly from a real file inside the sandbox."""
        rel = _norm_rel(path)
        fp = (self.root / rel).resolve()
        if not fp.is_file() or self.root not in fp.parents:
            out = json.dumps({"error": "not_found", "path": rel})
        else:
            lines = fp.read_text(encoding="utf-8").splitlines()
            s = max(1, start_line)
            e = min(len(lines), max(s, end_line))
            out = "\n".join(f"{i}: {lines[i - 1]}" for i in range(s, e + 1)) or "(empty file)"
        return self._record_turn(
            "file.read",
            {"path": rel, "start_line": start_line, "end_line": end_line},
            out,
            reasoning,
        )

    def file_edit(self, path: str, target: str, replacement: str, *, reasoning: str = "") -> str:
        """Apply an exact string replacement to a real file inside the sandbox."""
        rel = _norm_rel(path)
        norm_target = _norm_nfc_lf(target)
        norm_repl = _norm_nfc_lf(replacement)
        fp = (self.root / rel).resolve()
        if not fp.is_file() or self.root not in fp.parents:
            out = json.dumps({"error": "not_found", "path": rel})
        else:
            current = _norm_nfc_lf(fp.read_text(encoding="utf-8"))
            count = current.count(norm_target) if norm_target else 0
            if count == 0:
                out = json.dumps({"error": "target_not_found", "path": rel})
            elif count > 1:
                out = json.dumps({"error": "ambiguous_target", "path": rel, "matches": count})
            else:
                updated = current.replace(norm_target, norm_repl, 1)
                fp.write_text(updated, encoding="utf-8")
                out = f"Applied edit to {rel}"
        return self._record_turn(
            "file.edit",
            {"path": rel, "target": norm_target, "replacement": norm_repl},
            out,
            reasoning,
        )

    def shell_run(self, command: str, *, reasoning: str = "", timeout_sec: int | None = None) -> tuple[int, str]:
        """Run a real command inside the sandbox workspace and record exact stdout/stderr/exit_code."""
        if _BLOCKED_CMD_RE.search(command):
            raise ValueError(f"Blocked unsafe shell command in sandbox: {command!r}")
        env = {
            "PATH": os.environ.get("PATH", ""),
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONUTF8": "1",
            "PYTHONPATH": str(self.root),
            "HOME": str(self.root),
        }
        proc = subprocess.run(
            ["/bin/sh", "-c", command],
            cwd=str(self.root),
            capture_output=True,
            text=True,
            timeout=timeout_sec or self.timeout_sec,
            env=env,
        )
        parts = [p for p in (proc.stdout.strip(), proc.stderr.strip()) if p]
        body = "\n".join(parts)
        if f"exit_code={proc.returncode}" not in body:
            body = f"{body}\n(exit_code={proc.returncode})".strip()
        recorded = self._record_turn("shell.run", {"command": command}, body, reasoning)
        return proc.returncode, recorded

    def verify_hidden_tests(self, hidden_files: dict[str, bytes | str], command: str) -> tuple[int, str]:
        """Run held-out verification tests in a clean copy without writing them into programs/ or messages."""
        with tempfile.TemporaryDirectory(prefix=f"craftly_hidden_{self.case_id}_") as htmp:
            hroot = Path(htmp)
            for rel, data in self.export_program_files().items():
                short = rel[len(f"programs/{self.case_id}/") :]
                dest = hroot / short
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
            for rel, raw in hidden_files.items():
                dest = hroot / _norm_rel(rel)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(_norm_nfc_lf(raw).encode("utf-8") if isinstance(raw, str) else raw)
            proc = subprocess.run(
                shlex.split(command),
                cwd=str(hroot),
                capture_output=True,
                text=True,
                timeout=self.timeout_sec,
                env={"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "PYTHONPATH": str(hroot)},
            )
            return proc.returncode, ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()

    def export_program_files(self) -> dict[str, bytes]:
        """Collect the final sandbox repository state as normalized `programs/<case_id>/...` entries."""
        out: dict[str, bytes] = {}
        for fp in sorted(self.root.rglob("*")):
            if not fp.is_file() or any(part in _SKIP_DIRS for part in fp.parts):
                continue
            if fp.suffix == ".pyc":
                continue
            rel = fp.relative_to(self.root).as_posix()
            raw = fp.read_bytes()
            try:
                text = raw.decode("utf-8")
                raw = _norm_nfc_lf(text).encode("utf-8")
            except UnicodeDecodeError:
                pass
            out[f"programs/{self.case_id}/{rel}"] = raw
        return out
