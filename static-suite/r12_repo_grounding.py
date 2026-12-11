"""Static & replay verification that code.debug tool calls match real programs/<cid>/ files."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile

_ERROR_OUT_RE = re.compile(r"(?:not_found|target_not_found|ambiguous_target|no such file)", re.I)
_PYTHON_UNIT_CMD_RE = re.compile(r"^\s*(?:python3|python)\s+([^|;&<>]+?)(?:\s+2>&1)?\s*$")


def _norm_rel(raw: object) -> str:
    return str(raw or "").replace("\\", "/").strip().lstrip("./")


def _norm_lf(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _is_tool_err(content: str) -> bool:
    s = content.strip()
    if s.startswith("{"):
        try:
            obj = json.loads(s)
            if isinstance(obj, dict) and obj.get("error"):
                return True
        except Exception:
            pass
    return bool(_ERROR_OUT_RE.search(s))


def verify_repo_execution_grounding(
    cid: str,
    task: str,
    ordered_call_pairs: list[tuple[dict, str]],
    members: dict[str, bytes],
    *,
    replay_python_tests: bool = True,
    timeout_sec: int = 5,
) -> tuple[str | None, bool]:
    """Validate file.read/file.edit paths, applied replacements, and reversible pre/post Python runs."""
    if task != "code.debug":
        return None, False

    edits = [(tc, res) for tc, res in ordered_call_pairs if tc.get("name") == "file.edit"]
    if not edits:
        return None, False

    prog_prefix = f"programs/{cid}/"
    ex_prefix = f"exhibits/{cid}/"
    prog_texts: dict[str, str] = {}
    prog_raw: dict[str, bytes] = {}
    ex_paths: set[str] = set()

    for k, raw in members.items():
        if k.startswith(prog_prefix):
            rel = k[len(prog_prefix) :]
            prog_raw[rel] = raw
            prog_texts[rel] = _norm_lf(raw.decode("utf-8", "replace"))
        elif k.startswith(ex_prefix):
            ex_paths.add(k[len(ex_prefix) :])

    for tc, res in ordered_call_pairs:
        if tc.get("name") != "file.read" or _is_tool_err(res):
            continue
        rel = _norm_rel((tc.get("arguments") or {}).get("path"))
        if rel and rel not in prog_texts and rel not in ex_paths:
            return (
                f'Case {cid}: file.read path "{rel}" does not exist in programs/{cid}/ or exhibits/{cid}/',
                False,
            )

    applied_edits: list[tuple[str, str, str]] = []
    final_repl_by_file: dict[str, str] = {}
    for tc, res in edits:
        if _is_tool_err(res):
            continue
        args = tc.get("arguments") or {}
        rel = _norm_rel(args.get("path"))
        if not rel or rel not in prog_texts:
            return f'Case {cid}: file.edit target file "{rel}" is missing from programs/{cid}/', False
        target = _norm_lf(str(args.get("target") or ""))
        repl = _norm_lf(str(args.get("replacement") or ""))
        if repl:
            final_repl_by_file[rel] = repl
        applied_edits.append((rel, target, repl))

    for rel, repl in final_repl_by_file.items():
        if repl not in prog_texts.get(rel, ""):
            return (
                f'Case {cid}: file.edit replacement for "{rel}" does not match packed programs/{cid}/{rel}',
                False,
            )

    # Attempt clean reverse reconstruction -> verify initial pre-edit Python test fails & final passes
    if replay_python_tests and applied_edits:
        reconstructed = dict(prog_texts)
        reversible = True
        for rel, target, repl in reversed(applied_edits):
            cur = reconstructed.get(rel, "")
            if not target or not repl or cur.count(repl) != 1:
                reversible = False
                break
            reconstructed[rel] = cur.replace(repl, target, 1)

        if reversible:
            first_edit_pos = next(i for i, (tc, _) in enumerate(ordered_call_pairs) if tc.get("name") == "file.edit")
            pre_py_cmds = [
                str((tc.get("arguments") or {}).get("command") or "")
                for tc, _ in ordered_call_pairs[:first_edit_pos]
                if tc.get("name") == "shell.run" and _PYTHON_UNIT_CMD_RE.match(str((tc.get("arguments") or {}).get("command") or ""))
            ]
            last_edit_pos = len(ordered_call_pairs) - 1 - next(
                i for i, (tc, _) in enumerate(reversed(ordered_call_pairs)) if tc.get("name") == "file.edit"
            )
            post_py_cmds = [
                str((tc.get("arguments") or {}).get("command") or "")
                for tc, _ in ordered_call_pairs[last_edit_pos + 1 :]
                if tc.get("name") == "shell.run" and _PYTHON_UNIT_CMD_RE.match(str((tc.get("arguments") or {}).get("command") or ""))
            ]
            if pre_py_cmds and post_py_cmds:
                with tempfile.TemporaryDirectory(prefix=f"r12_replay_{cid}_") as tmp:
                    root = Path(tmp)
                    for rel, raw in prog_raw.items():
                        dest = root / rel
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        dest.write_text(reconstructed[rel], encoding="utf-8") if rel in reconstructed else dest.write_bytes(raw)
                    env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "PYTHONPATH": str(root)}
                    m_pre = _PYTHON_UNIT_CMD_RE.match(pre_py_cmds[-1])
                    assert m_pre is not None
                    pre_proc = subprocess.run(
                        [sys.executable, *shlex.split(m_pre.group(1))],
                        cwd=str(root),
                        capture_output=True,
                        text=True,
                        timeout=timeout_sec,
                        env=env,
                    )
                    if pre_proc.returncode == 0:
                        return (
                            f"Case {cid}: replayed pre-edit repo passed '{pre_py_cmds[-1]}' (expected failing test before file.edit)",
                            False,
                        )
                    for rel, target, repl in applied_edits:
                        fp = root / rel
                        txt = fp.read_text(encoding="utf-8")
                        if target not in txt:
                            return f'Case {cid}: file.edit target not found during replay on "{rel}"', False
                        fp.write_text(txt.replace(target, repl, 1), encoding="utf-8")
                    m_post = _PYTHON_UNIT_CMD_RE.match(post_py_cmds[-1])
                    assert m_post is not None
                    post_proc = subprocess.run(
                        [sys.executable, *shlex.split(m_post.group(1))],
                        cwd=str(root),
                        capture_output=True,
                        text=True,
                        timeout=timeout_sec,
                        env=env,
                    )
                    if post_proc.returncode != 0:
                        return (
                            f"Case {cid}: replayed post-edit '{post_py_cmds[-1]}' failed (exit_code={post_proc.returncode})",
                            False,
                        )

    return None, bool(final_repl_by_file)
