"""Automated multi-stack repo trajectory collector for r12.1-zip/1 (Git/Node/TS/Python)."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import shlex
import subprocess
import sys

try:
    from r12_repo_sandbox import RepoSandbox, SANDBOX_CUSTOM_TOOLS, _SKIP_DIRS
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from r12_repo_sandbox import RepoSandbox, SANDBOX_CUSTOM_TOOLS, _SKIP_DIRS

_FAILURE_CUE_RE = re.compile(
    r"(?:AssertionError|TypeError|ReferenceError|SyntaxError|ZeroDivisionError|Error:|FAIL|FAILED|not ok\b|exit_code=[1-9])",
    re.I,
)


def collect_folder_files(repo_dir: str | Path, *, max_file_bytes: int = 512_000) -> dict[str, bytes]:
    """Read source/test files from a local directory while excluding build and VCS directories."""
    root = Path(repo_dir).resolve()
    out: dict[str, bytes] = {}
    for fp in sorted(root.rglob("*")):
        if not fp.is_file() or any(part in _SKIP_DIRS for part in fp.relative_to(root).parts):
            continue
        if fp.stat().st_size > max_file_bytes:
            continue
        out[fp.relative_to(root).as_posix()] = fp.read_bytes()
    return out


def _invoke_external_agent(agent_cmd: str, state: dict, *, timeout_sec: int = 60) -> dict:
    proc = subprocess.run(
        shlex.split(agent_cmd),
        input=json.dumps(state, ensure_ascii=False),
        capture_output=True,
        text=True,
        timeout=timeout_sec,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()[:300]
        raise RuntimeError(f"agent-cmd exited {proc.returncode}: {err}")
    raw = (proc.stdout or "").strip()
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"agent-cmd did not emit valid JSON: {exc}") from exc
    if not isinstance(payload, dict):
        raise ValueError("agent-cmd output must be a JSON object")
    return payload


def run_agent_loop(
    sandbox: RepoSandbox,
    *,
    user_prompt: str,
    policy_fn=None,
    agent_cmd: str | None = None,
    max_steps: int = 16,
    agent_timeout_sec: int = 60,
) -> dict:
    """Drive a live multi-turn loop inside RepoSandbox and return final response metadata."""
    if policy_fn is None and not agent_cmd:
        raise ValueError("Provide either policy_fn or agent_cmd to run_agent_loop")
    sandbox.add_user_message(user_prompt)

    for step in range(1, max_steps + 1):
        state = {
            "case_id": sandbox.case_id,
            "step": step,
            "max_steps": max_steps,
            "user_prompt": user_prompt,
            "messages": sandbox.messages,
            "custom_tools": SANDBOX_CUSTOM_TOOLS,
        }
        decision = policy_fn(state) if policy_fn is not None else _invoke_external_agent(
            str(agent_cmd), state, timeout_sec=agent_timeout_sec
        )
        action = str(decision.get("action") or "tool").strip().lower()
        if action == "final":
            final_text = str(decision.get("content") or decision.get("answer") or "").strip()
            if not final_text:
                raise ValueError("Final agent decision missing assistant content/answer")
            sandbox.add_final_assistant_message(final_text)
            return decision

        if action != "tool":
            raise ValueError(f"Unsupported agent loop action: {action!r}")
        tool_name = str(decision.get("tool") or decision.get("name") or "").strip()
        arguments = decision.get("arguments") or {}
        reasoning = str(decision.get("reasoning") or "").strip()
        if not isinstance(arguments, dict):
            raise ValueError(f"Tool arguments for {tool_name!r} must be a dict")
        sandbox.apply_tool_call(tool_name, arguments, reasoning=reasoning)

    raise RuntimeError(f"Agent loop reached max_steps={max_steps} without returning action='final'")


def _first_failure_log_quote(messages: list[dict]) -> tuple[str | None, str | None]:
    calls_by_id: dict[str, str] = {}
    for m in messages:
        for tc in m.get("tool_calls") or []:
            if isinstance(tc, dict) and tc.get("id") and tc.get("name"):
                calls_by_id[str(tc["id"])] = str(tc["name"])
    for m in messages:
        if m.get("role") != "tool":
            continue
        tname = calls_by_id.get(str(m.get("tool_call_id") or ""))
        if tname not in ("shell.run", "python.run"):
            continue
        txt = str(m.get("content") or "")
        if "exit_code=0" in txt and "FAIL" not in txt:
            continue
        if _FAILURE_CUE_RE.search(txt):
            lines = [ln.strip() for ln in txt.splitlines() if _FAILURE_CUE_RE.search(ln) and not ln.strip().startswith("(exit_code=")]
            quote = (lines[0] if lines else txt.splitlines()[0].strip())[:160]
            if quote and quote in txt:
                return txt, quote
    return None, None


def build_repo_case_bundle(
    sandbox: RepoSandbox,
    *,
    task: str = "code.debug",
    language: str = "en",
    difficulty: int = 4,
    answer: str = "",
    test_command: str | None = None,
    variant_of: str | None = None,
    final_content_needs_exhibit_ref: bool = True,
) -> dict:
    """Build an r12.1-zip/1 case record, exhibit map, and programs map from a RepoSandbox run."""
    cid = sandbox.case_id
    progs = sandbox.export_program_files()
    fail_log, quote = _first_failure_log_quote(sandbox.messages)

    exhibits_meta: list[dict] = []
    exhibit_files: dict[str, bytes] = {}
    citations: list[dict] = []
    if fail_log and quote:
        ex_path = f"exhibits/{cid}/failure.log"
        exhibit_files[ex_path] = fail_log.encode("utf-8")
        exhibits_meta.append({
            "exhibit_id": "e1",
            "kind": "log",
            "path": ex_path,
            "source_url": None,
            "retrieved_at": None,
            "licence": "craftly-team",
            "first_visible_turn": 1,
            "invented": True,
        })
        citations.append({"claim": "Observed pre-fix test/command failure", "exhibit_id": "e1", "quote": quote})
        if final_content_needs_exhibit_ref and sandbox.messages and sandbox.messages[-1].get("role") == "assistant":
            last = str(sandbox.messages[-1].get("content") or "")
            if "[e1]" not in last:
                sandbox.messages[-1]["content"] = f"{last.rstrip()} [e1]".strip()

    chk: dict = {"type": "program_tests"}
    if test_command and test_command.strip():
        chk["test_command"] = test_command.strip()

    final_ans = answer.strip() or str((sandbox.messages[-1] if sandbox.messages else {}).get("content") or "").strip()
    case_obj = {
        "case_id": cid,
        "variant_of": variant_of,
        "task": task,
        "language": language,
        "difficulty": int(difficulty),
        "messages": sandbox.messages,
        "exhibits": exhibits_meta,
        "answer": final_ans,
        "check": chk,
        "citations": citations,
        "noise": [],
    }
    return {
        "case": case_obj,
        "exhibits": exhibit_files,
        "programs": progs,
        "custom_tools": SANDBOX_CUSTOM_TOOLS,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Collect real multi-stack RepoSandbox rollouts into r12.1-zip/1 case bundles")
    src_group = ap.add_mutually_exclusive_group(required=True)
    src_group.add_argument("--repo-dir", help="Path to local workspace folder to snapshot into the sandbox")
    src_group.add_argument("--git-repo", help="Path to local git repo to snapshot via git ls-tree")
    ap.add_argument("--git-rev", default="HEAD", help="Git commit/branch/tag to snapshot when using --git-repo")
    ap.add_argument("--case-id", required=True, help="Stable case_id (e.g. b001-0001)")
    ap.add_argument("--task", default="code.debug", choices=("code.debug", "code.write"))
    ap.add_argument("--language", default="en", choices=("en", "bn", "mixed"))
    ap.add_argument("--difficulty", type=int, default=4)
    ap.add_argument("--prompt", required=True, help="Initial user prompt for the engineering agent")
    ap.add_argument("--agent-cmd", required=True, help="Executable/command receiving state JSON via stdin & returning decision JSON")
    ap.add_argument("--test-cmd", help="Optional test command recorded in check.test_command and verified after rollout")
    ap.add_argument("--max-steps", type=int, default=16)
    ap.add_argument("--no-git", action="store_true", help="Do not initialize isolated .git inside the sandbox")
    ap.add_argument("--out-dir", required=True, help="Directory to write case.json, exhibits/, and programs/")
    args = ap.parse_args(argv)

    with (
        RepoSandbox.from_git_repo(args.case_id, args.git_repo, commit=args.git_rev, init_git=not args.no_git)
        if args.git_repo
        else RepoSandbox(args.case_id, collect_folder_files(args.repo_dir), init_git=not args.no_git)
    ) as sb:
        decision = run_agent_loop(sb, user_prompt=args.prompt, agent_cmd=args.agent_cmd, max_steps=args.max_steps)
        if args.test_cmd:
            exit_c, out_txt = sb.shell_run(args.test_cmd, reasoning="Final verification check command")
            if exit_c != 0:
                raise RuntimeError(f"Final --test-cmd '{args.test_cmd}' failed (exit {exit_c}): {out_txt[:240]}")
        bundle = build_repo_case_bundle(
            sb,
            task=args.task,
            language=args.language,
            difficulty=args.difficulty,
            answer=str(decision.get("answer") or ""),
            test_command=args.test_cmd,
        )

    out_root = Path(args.out_dir)
    out_root.mkdir(parents=True, exist_ok=True)
    (out_root / f"{args.case_id}.case.json").write_text(
        json.dumps(bundle["case"], ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    for rel, raw in {**bundle["exhibits"], **bundle["programs"]}.items():
        dest = out_root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(raw)
    print(json.dumps({
        "ok": True,
        "case_id": args.case_id,
        "messages": len(bundle["case"]["messages"]),
        "exhibits": len(bundle["exhibits"]),
        "program_files": len(bundle["programs"]),
        "out_dir": str(out_root),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
