import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

from r12_repo_collector import build_repo_case_bundle, collect_folder_files, run_agent_loop
from r12_repo_sandbox import RepoSandbox, SANDBOX_CUSTOM_TOOLS
import r12_rlvr
import r12_validator as r12
from test_r12_validator import _make_base_10_cases


def _pack_zip(batch_id: str, cases: list[dict], exhibits: dict[str, bytes], programs: dict[str, bytes]) -> bytes:
    files = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n").encode("utf-8"), **exhibits, **programs}
    sha = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
    manifest = {
        "format_version": "r12.1-zip/1",
        "batch_id": batch_id,
        "created": "2026-12-12",
        "authors": ["author_alpha"],
        "tools_used": [{"name": "gemini", "purpose": "editing"}],
        "custom_tools": SANDBOX_CUSTOM_TOOLS,
        "licence": "craftly-team",
        "case_count": len(cases),
        "sha256": sha,
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
        for k, v in sorted(files.items()):
            zf.writestr(k, v)
    return buf.getvalue()


class R12RepoSandboxTests(unittest.TestCase):
    def test_real_sandbox_trajectory_validates_and_replays_cleanly(self) -> None:
        cid = "b001-0001"
        initial_repo = {
            "src/__init__.py": "",
            "src/ledger.py": (
                "def compute_share(total: int, count: int) -> float:\n"
                "    # Bug: crashes on count == 0 and drops rounding\n"
                "    return total / count\n"
            ),
            "tests/test_ledger.py": (
                "import unittest\n"
                "from src.ledger import compute_share\n\n"
                "class TestLedger(unittest.TestCase):\n"
                "    def test_split(self):\n"
                "        self.assertEqual(compute_share(100, 4), 25.0)\n"
                "    def test_zero_count(self):\n"
                "        self.assertEqual(compute_share(100, 0), 0.0)\n\n"
                "if __name__ == '__main__':\n"
                "    unittest.main()\n"
            ),
        }

        with RepoSandbox(
            cid,
            initial_repo,
            system_prompt="You are a careful engineering agent. Verify failures before editing and cite logs as [exhibit_id].",
        ) as sb:
            sb.add_user_message("Fix compute_share() in src/ledger.py so count == 0 returns 0.0 instead of crashing.")
            search_out = sb.repo_search("def compute_share", path="src", reasoning="Locate compute_share inside src/ first.")
            self.assertIn("src/ledger.py:1:", search_out)

            code_pre, fail_out = sb.shell_run(
                "python3 -m unittest discover -s tests",
                reasoning="Run unit tests before editing to reproduce the failure on count == 0.",
            )
            self.assertNotEqual(code_pre, 0)
            self.assertIn("ZeroDivisionError", fail_out)

            read_out = sb.file_read(
                "src/ledger.py",
                start_line=1,
                end_line=10,
                reasoning="Inspect src/ledger.py around compute_share before patching.",
            )
            self.assertIn("return total / count", read_out)

            bad_edit = sb.file_edit(
                "src/ledger.py",
                "missing snippet",
                "pass",
                reasoning="Attempt patch using stale anchor text.",
            )
            self.assertIn("target_not_found", bad_edit)

            ok_edit = sb.file_edit(
                "src/ledger.py",
                "    # Bug: crashes on count == 0 and drops rounding\n    return total / count",
                "    if count <= 0:\n        return 0.0\n    return round(total / count, 2)",
                reasoning="ZeroDivisionError confirmed at return total / count; guard non-positive count and return 0.0.",
            )
            self.assertIn("Applied edit", ok_edit)

            code_post, pass_out = sb.shell_run(
                "python3 -m unittest discover -s tests",
                reasoning="Re-run the test suite to verify both split and zero-count cases pass.",
            )
            self.assertEqual(code_post, 0)
            self.assertIn("OK", pass_out)

            hid_code, hid_out = sb.verify_hidden_tests(
                {
                    "tests/test_hidden.py": (
                        "import unittest\nfrom src.ledger import compute_share\n"
                        "class H(unittest.TestCase):\n"
                        "    def test_neg(self): self.assertEqual(compute_share(50, -2), 0.0)\n"
                    )
                },
                "python3 -m unittest tests/test_hidden.py",
            )
            self.assertEqual(hid_code, 0, hid_out)

            sb.add_final_assistant_message(
                "Fixed `compute_share` in `src/ledger.py` to guard `count <= 0` after reproducing `ZeroDivisionError` [e1]."
            )
            progs = sb.export_program_files()
            self.assertFalse(any("test_hidden.py" in k for k in progs))

            cases, exhibits, _ = _make_base_10_cases()
            exhibits[f"exhibits/{cid}/e1.txt"] = fail_out.encode("utf-8")
            first_fail_line = next(ln for ln in fail_out.splitlines() if "ZeroDivisionError" in ln)
            cases[0] = {
                "case_id": cid,
                "variant_of": None,
                "task": "code.debug",
                "language": "en",
                "difficulty": 4,
                "messages": sb.messages,
                "exhibits": [
                    {
                        "exhibit_id": "e1",
                        "kind": "log",
                        "path": f"exhibits/{cid}/e1.txt",
                        "source_url": None,
                        "retrieved_at": None,
                        "licence": "craftly-team",
                        "first_visible_turn": 1,
                        "invented": True,
                    }
                ],
                "answer": "Fixed ZeroDivisionError in compute_share; 2/2 tests pass.",
                "check": {"type": "program_tests"},
                "citations": [{"claim": "ZeroDivisionError on count=0", "exhibit_id": "e1", "quote": first_fail_line}],
                "noise": [],
            }

            raw_good = _pack_zip("sandbox_ok", cases, exhibits, progs)
            res_good = r12.validate_r12_zip_bytes(raw_good)
            self.assertTrue(res_good["ok"], res_good["defects"])
            self.assertEqual(res_good["summary"]["repo_grounded_cases"], 1)

            # Mutating the applied file.edit replacement to fabricated code not matching programs/ must reject
            bad_cases = json.loads(json.dumps(cases))
            bad_cases[0]["messages"][10]["tool_calls"][0]["arguments"]["replacement"] = "return 9999"
            raw_bad = _pack_zip("sandbox_bad", bad_cases, exhibits, progs)
            res_bad = r12.validate_r12_zip_bytes(raw_bad)
            self.assertFalse(res_bad["ok"])
            self.assertIn("does not match packed", res_bad["defects"][0])

    @unittest.skipUnless(shutil.which("git") and shutil.which("node"), "Requires git and node on PATH")
    def test_git_snapshot_node_multi_stack_collector_and_file_write(self) -> None:
        cid = "b001-0001"
        with tempfile.TemporaryDirectory(prefix="craftly_git_src_") as src_tmp:
            repo = Path(src_tmp)
            (repo / "src").mkdir()
            (repo / "src" / "math.mjs").write_text(
                "export function clampDiscount(subtotal, discount) {\n  return subtotal - discount;\n}\n",
                encoding="utf-8",
            )
            (repo / "math.test.mjs").write_text(
                "import test from 'node:test';\n"
                "import assert from 'node:assert/strict';\n"
                "import { clampDiscount } from './src/math.mjs';\n\n"
                "test('clamps negative discount result to zero', () => {\n"
                "  assert.equal(clampDiscount(50, 80), 0);\n"
                "  assert.equal(clampDiscount(100, 30), 70);\n"
                "});\n",
                encoding="utf-8",
            )
            git_env = {
                "PATH": subprocess.os.environ.get("PATH", ""),
                "GIT_AUTHOR_NAME": "Test",
                "GIT_AUTHOR_EMAIL": "test@example.com",
                "GIT_COMMITTER_NAME": "Test",
                "GIT_COMMITTER_EMAIL": "test@example.com",
                "GIT_CONFIG_NOSYSTEM": "1",
            }
            subprocess.run(["git", "init", "-q"], cwd=str(repo), env=git_env, check=True)
            subprocess.run(["git", "config", "user.name", "Test"], cwd=str(repo), env=git_env, check=True)
            subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=str(repo), env=git_env, check=True)
            subprocess.run(["git", "add", "-A"], cwd=str(repo), env=git_env, check=True)
            subprocess.run(["git", "commit", "-q", "-m", "buggy seed"], cwd=str(repo), env=git_env, check=True)

            with RepoSandbox.from_git_repo(cid, repo) as sb:
                def scripted_policy(state: dict) -> dict:
                    step = state["step"]
                    if step == 1:
                        return {
                            "action": "tool",
                            "tool": "shell.run",
                            "arguments": {"command": "git status --short && node --test math.test.mjs"},
                            "reasoning": "Verify clean git status and reproduce the failing Node test first.",
                        }
                    if step == 2:
                        return {
                            "action": "tool",
                            "tool": "file.read",
                            "arguments": {"path": "src/math.mjs", "start_line": 1, "end_line": 10},
                            "reasoning": "Inspect clampDiscount before patching src/math.mjs.",
                        }
                    if step == 3:
                        return {
                            "action": "tool",
                            "tool": "file.edit",
                            "arguments": {
                                "path": "src/math.mjs",
                                "target": "  return subtotal - discount;",
                                "replacement": "  return Math.max(0, subtotal - discount);",
                            },
                            "reasoning": "Clamp subtraction result to non-negative floor zero in src/math.mjs.",
                        }
                    if step == 4:
                        return {
                            "action": "tool",
                            "tool": "shell.run",
                            "arguments": {"command": "git diff --stat && node --test math.test.mjs"},
                            "reasoning": "Confirm patch via git diff and re-run node --test math.test.mjs.",
                        }
                    return {
                        "action": "final",
                        "content": "Clamped `clampDiscount` in `src/math.mjs` with `Math.max(0, subtotal - discount)` so over-discounts do not go negative [e1].",
                        "answer": "Fixed clampDiscount in src/math.mjs; node --test passes.",
                    }

                run_agent_loop(
                    sb,
                    user_prompt="Fix clampDiscount in src/math.mjs so discounts above subtotal return 0.",
                    policy_fn=scripted_policy,
                )
                bundle = build_repo_case_bundle(sb, task="code.debug", language="en", difficulty=4, test_command="node --test math.test.mjs")
                self.assertFalse(any(".git/" in k for k in bundle["programs"]))

                cases, exhibits, _ = _make_base_10_cases()
                cases[0] = bundle["case"]
                exhibits.update(bundle["exhibits"])
                raw_zip = _pack_zip("node_git_ok", cases, exhibits, bundle["programs"])
                vres = r12.validate_r12_zip_bytes(raw_zip)
                self.assertTrue(vres["ok"], vres["defects"])
                self.assertEqual(vres["summary"]["repo_grounded_cases"], 1)

                # Also verify RLVR multi-stack export + scoring on Node test files
                with tempfile.TemporaryDirectory(prefix="rlvr_node_") as rtmp:
                    zp = Path(rtmp) / "in" / "node_git_ok.zip"
                    zp.parent.mkdir(parents=True)
                    zp.write_bytes(raw_zip)
                    r12_rlvr.export_rlvr_dataset(zp.parent, Path(rtmp) / "out", val_ratio=0.0)
                    rows = [json.loads(ln) for ln in (Path(rtmp) / "out" / "rlvr_train.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
                    node_row = next(r for r in rows if r["id"].endswith(cid))
                    self.assertIn("src/math.mjs", node_row["initial_repo"])
                    scored_ok = r12_rlvr.score_rlvr_rollout(
                        node_row,
                        "Done",
                        candidate_files={"src/math.mjs": "export function clampDiscount(subtotal, discount) {\n  return Math.max(0, subtotal - discount);\n}\n"},
                    )
                    self.assertEqual(scored_ok["reward"], 1.0, scored_ok["reasons"])

    def test_file_write_grounding_and_external_agent_cmd_collector(self) -> None:
        cid = "b001-0001"
        with tempfile.TemporaryDirectory(prefix="craftly_agent_cmd_") as tmp:
            ws = Path(tmp) / "ws"
            ws.mkdir()
            (ws / "test_greeter.py").write_text(
                "import unittest\nfrom greeter import greet\n\nclass T(unittest.TestCase):\n    def test_hi(self):\n        self.assertEqual(greet('Mia'), 'Hello, Mia!')\n",
                encoding="utf-8",
            )
            agent_py = Path(tmp) / "mock_agent.py"
            agent_py.write_text(
                "import json, sys\n"
                "s = json.load(sys.stdin)\n"
                "step = s['step']\n"
                "if step == 1:\n"
                "    out = {'action': 'tool', 'tool': 'file.write', 'arguments': {'path': 'test_greeter.py', 'content': 'dup', 'overwrite': False}, 'reasoning': 'Ensure overwrite=False fails safely when file exists.'}\n"
                "elif step == 2:\n"
                "    out = {'action': 'tool', 'tool': 'file.write', 'arguments': {'path': 'greeter.py', 'content': 'def greet(name: str) -> str:\\n    return f\"Hello, {name}!\"\\n'}, 'reasoning': 'Write missing greeter.py module implementing greet(name).'}\n"
                "elif step == 3:\n"
                "    out = {'action': 'tool', 'tool': 'shell.run', 'arguments': {'command': 'python3 -m unittest test_greeter.py'}, 'reasoning': 'Run unit tests to verify new greeter.py implementation.'}\n"
                "else:\n"
                "    out = {'action': 'final', 'content': 'Implemented greet(name) in greeter.py and verified unit tests pass.', 'answer': 'Implemented greeter.py; tests pass.'}\n"
                "print(json.dumps(out))\n",
                encoding="utf-8",
            )
            with RepoSandbox(cid, collect_folder_files(ws)) as sb:
                run_agent_loop(
                    sb,
                    user_prompt="Implement greeter.py so test_greeter.py passes.",
                    agent_cmd=f"{sys.executable} {agent_py}",
                    max_steps=8,
                )
                bundle = build_repo_case_bundle(sb, task="code.write", language="en", difficulty=3)
                cases, exhibits, _ = _make_base_10_cases()
                cases[0] = bundle["case"]
                raw_zip = _pack_zip("code_write_ok", cases, exhibits, bundle["programs"])
                vres = r12.validate_r12_zip_bytes(raw_zip)
                self.assertTrue(vres["ok"], vres["defects"])
                self.assertEqual(vres["summary"]["repo_grounded_cases"], 1)

                # Mutating file.write content to mismatch packed programs/ must fail validation
                bad_cases = json.loads(json.dumps(cases))
                bad_cases[0]["messages"][3]["tool_calls"][0]["arguments"]["content"] = "def greet(name): return 'WRONG'\n"
                bad_zip = _pack_zip("code_write_bad", bad_cases, exhibits, bundle["programs"])
                bad_res = r12.validate_r12_zip_bytes(bad_zip)
                self.assertFalse(bad_res["ok"])
                self.assertIn("file.write content", bad_res["defects"][0])


if __name__ == "__main__":
    unittest.main()
