"""Static & replay verification that code.debug / code.write repo tool calls match real programs/<cid>/ files."""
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

_ERROR_OUT_RE = re.compile(r"(?:not_found|target_not_found|ambiguous_target|invalid_path|already_exists|no such file)", re.I)
_PYTHON_UNIT_CMD_RE = re.compile(r"^\s*(?:python3|python)\s+([^|;&<>]+?)(?:\s+2>&1)?\s*$")
_NODE_TEST_CMD_RE = re.compile(r"^\s*node\s+([^|;&<>]+?)(?:\s+2>&1)?\s*$")


def _parse_safe_replay_cmd(command: str) -> list[str] | None:
    m_py = _PYTHON_UNIT_CMD_RE.match(command)
    if m_py:
        return [sys.executable, *shlex.split(m_py.group(1))]
    m_js = _NODE_TEST_CMD_RE.match(command)
    if m_js and shutil.which("node"):
        return ["node", *shlex.split(m_js.group(1))]
    return None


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
    """Validate file.read/file.edit/file.write paths, contents, and reversible pre/post test runs."""
    if task not in ("code.debug", "code.write"):
        return None, False

    muts = [(tc, res) for tc, res in ordered_call_pairs if tc.get("name") in ("file.edit", "file.write")]
    if not muts:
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

    applied_ops: list[tuple[str, str, str, str]] = []
    last_op_by_file: dict[str, tuple[str, str]] = {}
    has_write = False
    for tc, res in muts:
        if _is_tool_err(res):
            continue
        name = str(tc.get("name") or "")
        args = tc.get("arguments") or {}
        rel = _norm_rel(args.get("path"))
        if not rel or rel not in prog_texts:
            return f'Case {cid}: {name} target file "{rel}" is missing from programs/{cid}/', False
        if name == "file.edit":
            target = _norm_lf(str(args.get("target") or ""))
            repl = _norm_lf(str(args.get("replacement") or ""))
            if repl:
                last_op_by_file[rel] = ("edit", repl)
            applied_ops.append(("edit", rel, target, repl))
        else:
            has_write = True
            content = _norm_lf(str(args.get("content") or ""))
            last_op_by_file[rel] = ("write", content)
            applied_ops.append(("write", rel, "", content))

    for rel, (op_kind, val) in last_op_by_file.items():
        packed = prog_texts.get(rel, "")
        if op_kind == "write":
            if packed != val:
                return (
                    f'Case {cid}: file.write content for "{rel}" does not match packed programs/{cid}/{rel}',
                    False,
                )
        elif val and val not in packed:
            return (
                f'Case {cid}: file.edit replacement for "{rel}" does not match packed programs/{cid}/{rel}',
                False,
            )

    # Attempt clean reverse reconstruction on code.debug -> verify initial pre-edit test fails & final passes
    edit_only = [(rel, target, repl) for kind, rel, target, repl in applied_ops if kind == "edit"]
    if replay_python_tests and task == "code.debug" and edit_only and not has_write:
        reconstructed = dict(prog_texts)
        reversible = True
        for rel, target, repl in reversed(edit_only):
            cur = reconstructed.get(rel, "")
            if not target or not repl or cur.count(repl) != 1:
                reversible = False
                break
            reconstructed[rel] = cur.replace(repl, target, 1)

        if reversible:
            first_mut_pos = next(i for i, (tc, _) in enumerate(ordered_call_pairs) if tc.get("name") in ("file.edit", "file.write"))
            pre_cmds = [
                parsed
                for tc, _ in ordered_call_pairs[:first_mut_pos]
                if tc.get("name") == "shell.run"
                for parsed in [_parse_safe_replay_cmd(str((tc.get("arguments") or {}).get("command") or ""))]
                if parsed is not None
            ]
            last_mut_pos = len(ordered_call_pairs) - 1 - next(
                i for i, (tc, _) in enumerate(reversed(ordered_call_pairs)) if tc.get("name") in ("file.edit", "file.write")
            )
            post_cmds = [
                parsed
                for tc, _ in ordered_call_pairs[last_mut_pos + 1 :]
                if tc.get("name") == "shell.run"
                for parsed in [_parse_safe_replay_cmd(str((tc.get("arguments") or {}).get("command") or ""))]
                if parsed is not None
            ]
            if pre_cmds and post_cmds:
                with tempfile.TemporaryDirectory(prefix=f"r12_replay_{cid}_") as tmp:
                    root = Path(tmp)
                    for rel, raw in prog_raw.items():
                        dest = root / rel
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        dest.write_text(reconstructed[rel], encoding="utf-8") if rel in reconstructed else dest.write_bytes(raw)
                    env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "PYTHONPATH": str(root)}
                    pre_proc = subprocess.run(
                        pre_cmds[-1],
                        cwd=str(root),
                        capture_output=True,
                        text=True,
                        timeout=timeout_sec,
                        env=env,
                    )
                    if pre_proc.returncode == 0:
                        return (
                            f"Case {cid}: replayed pre-edit repo passed '{' '.join(pre_cmds[-1])}' (expected failing test before file.edit)",
                            False,
                        )
                    for rel, target, repl in edit_only:
                        fp = root / rel
                        txt = fp.read_text(encoding="utf-8")
                        if target not in txt:
                            return f'Case {cid}: file.edit target not found during replay on "{rel}"', False
                        fp.write_text(txt.replace(target, repl, 1), encoding="utf-8")
                    post_proc = subprocess.run(
                        post_cmds[-1],
                        cwd=str(root),
                        capture_output=True,
                        text=True,
                        timeout=timeout_sec,
                        env=env,
                    )
                    if post_proc.returncode != 0:
                        return (
                            f"Case {cid}: replayed post-edit '{' '.join(post_cmds[-1])}' failed (exit_code={post_proc.returncode})",
                            False,
                        )

    return None, bool(last_op_by_file)
