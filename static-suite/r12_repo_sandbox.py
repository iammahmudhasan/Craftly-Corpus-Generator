"""Real isolated repository sandbox & live trajectory recorder for r12.1-zip/1 multi-stack cases."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import unicodedata

_BLOCKED_CMD_RE = re.compile(
    r"(?:^|[;&|\s])(?:rm\s+-rf\s+/|curl\b|wget\b|nc\b|ssh\b|scp\b|mkfs\b|dd\s+if=|shutdown\b|reboot\b|sudo\b|su\s)",
    re.I,
)
_SKIP_DIRS = {"__pycache__", ".git", ".pytest_cache", ".mypy_cache", ".ruff_cache", "node_modules", ".next", "dist", "coverage"}

SANDBOX_CUSTOM_TOOLS = {
    "repo.search": {"query": "string", "path": "string"},
    "file.read": {"path": "string", "start_line": "integer", "end_line": "integer"},
    "file.edit": {"path": "string", "target": "string", "replacement": "string"},
    "file.write": {"path": "string", "content": "string"},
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
    """Executes real repo.search, file.read, file.edit, file.write, and shell.run inside a temp workspace."""

    def __init__(
        self,
        case_id: str,
        initial_files: dict[str, bytes | str],
        *,
        system_prompt: str | None = None,
        timeout_sec: int = 10,
        init_git: bool = False,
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

        if init_git:
            self.init_git_repo()

    @classmethod
    def from_git_repo(
        cls,
        case_id: str,
        repo_path: str | Path,
        *,
        commit: str = "HEAD",
        system_prompt: str | None = None,
        timeout_sec: int = 15,
        init_git: bool = True,
        max_file_bytes: int = 512_000,
    ) -> "RepoSandbox":
        """Create an isolated RepoSandbox seeded from tracked files of a local git repository snapshot."""
        src = Path(repo_path).resolve()
        ls = subprocess.run(
            ["git", "-C", str(src), "ls-tree", "-r", "-z", "--name-only", commit],
            capture_output=True,
            check=True,
            timeout=timeout_sec,
        )
        initial_files: dict[str, bytes] = {}
        for raw_name in ls.stdout.split(b"\x00"):
            if not raw_name:
                continue
            rel = raw_name.decode("utf-8", "replace")
            if any(part in _SKIP_DIRS for part in Path(rel).parts):
                continue
            show = subprocess.run(
                ["git", "-C", str(src), "show", f"{commit}:{rel}"],
                capture_output=True,
                timeout=timeout_sec,
            )
            if show.returncode == 0 and len(show.stdout) <= max_file_bytes:
                initial_files[rel] = show.stdout
        return cls(
            case_id,
            initial_files,
            system_prompt=system_prompt,
            timeout_sec=timeout_sec,
            init_git=init_git,
        )

    def _safe_env(self, *, extra: dict[str, str] | None = None, cwd_root: Path | None = None) -> dict[str, str]:
        base_root = cwd_root or self.root
        env = {
            "PATH": os.environ.get("PATH", ""),
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONUTF8": "1",
            "PYTHONPATH": str(base_root),
            "HOME": str(base_root),
            "CI": "1",
            "NO_COLOR": "1",
            "GIT_TERMINAL_PROMPT": "0",
            "GIT_CONFIG_NOSYSTEM": "1",
            "NPM_CONFIG_UPDATE_NOTIFIER": "false",
            "NODE_NO_WARNINGS": "1",
        }
        if extra:
            env.update(extra)
        return env

    def init_git_repo(self, *, author_name: str = "Craftly Agent", author_email: str = "agent@craftly.example") -> None:
        """Initialize an isolated .git history inside self.root so git diff/status commands work safely."""
        if not shutil.which("git"):
            return
        env = self._safe_env(
            extra={
                "GIT_AUTHOR_NAME": author_name,
                "GIT_AUTHOR_EMAIL": author_email,
                "GIT_COMMITTER_NAME": author_name,
                "GIT_COMMITTER_EMAIL": author_email,
            }
        )
        subprocess.run(["git", "init", "-q"], cwd=str(self.root), env=env, check=True, timeout=self.timeout_sec)
        subprocess.run(["git", "config", "user.name", author_name], cwd=str(self.root), env=env, check=True, timeout=self.timeout_sec)
        subprocess.run(["git", "config", "user.email", author_email], cwd=str(self.root), env=env, check=True, timeout=self.timeout_sec)
        subprocess.run(["git", "add", "-A"], cwd=str(self.root), env=env, check=True, timeout=self.timeout_sec)
        subprocess.run(
            ["git", "commit", "-q", "--allow-empty", "-m", "initial snapshot"],
            cwd=str(self.root),
            env=env,
            check=True,
            timeout=self.timeout_sec,
        )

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

    def file_write(
        self,
        path: str,
        content: str,
        *,
        overwrite: bool = True,
        reasoning: str = "",
    ) -> str:
        """Create or replace a UTF-8 file inside the sandbox and record the tool turn."""
        norm_content = _norm_nfc_lf(content)
        try:
            rel = _norm_rel(path)
        except ValueError:
            rel = str(path or "").strip()
            out = json.dumps({"error": "invalid_path", "path": rel})
            return self._record_turn("file.write", {"path": rel, "content": norm_content}, out, reasoning)
        fp = (self.root / rel).resolve()
        if self.root not in fp.parents:
            out = json.dumps({"error": "invalid_path", "path": rel})
        elif not overwrite and fp.exists():
            out = json.dumps({"error": "already_exists", "path": rel})
        else:
            fp.parent.mkdir(parents=True, exist_ok=True)
            fp.write_text(norm_content, encoding="utf-8")
            out = f"Wrote {len(norm_content.encode('utf-8'))} bytes to {rel}"
        return self._record_turn("file.write", {"path": rel, "content": norm_content}, out, reasoning)

    def shell_run(
        self,
        command: str,
        *,
        reasoning: str = "",
        timeout_sec: int | None = None,
        env_extra: dict[str, str] | None = None,
    ) -> tuple[int, str]:
        """Run a real command inside the sandbox workspace and record exact stdout/stderr/exit_code."""
        if _BLOCKED_CMD_RE.search(command):
            raise ValueError(f"Blocked unsafe shell command in sandbox: {command!r}")
        env = self._safe_env(extra=env_extra)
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

    def apply_tool_call(self, name: str, arguments: dict, *, reasoning: str = "") -> tuple[int | None, str]:
        """Dispatch a single sandbox custom tool call by name and return (exit_code_or_none, output)."""
        args = arguments or {}
        if name == "repo.search":
            return None, self.repo_search(str(args.get("query") or ""), str(args.get("path") or "."), reasoning=reasoning)
        if name == "file.read":
            return None, self.file_read(
                str(args.get("path") or ""),
                start_line=int(args.get("start_line") or 1),
                end_line=int(args.get("end_line") or 120),
                reasoning=reasoning,
            )
        if name == "file.edit":
            return None, self.file_edit(
                str(args.get("path") or ""),
                str(args.get("target") or ""),
                str(args.get("replacement") or ""),
                reasoning=reasoning,
            )
        if name == "file.write":
            return None, self.file_write(
                str(args.get("path") or ""),
                str(args.get("content") or ""),
                overwrite=bool(args.get("overwrite", True)),
                reasoning=reasoning,
            )
        if name == "shell.run":
            return self.shell_run(str(args.get("command") or ""), reasoning=reasoning)
        raise ValueError(f"Unsupported sandbox tool: {name!r}")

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
                env=self._safe_env(cwd_root=hroot),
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
