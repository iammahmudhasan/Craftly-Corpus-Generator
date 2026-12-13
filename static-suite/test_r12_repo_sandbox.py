import hashlib
import io
import json
import unittest
import zipfile

from r12_repo_sandbox import RepoSandbox, SANDBOX_CUSTOM_TOOLS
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

            cases, exhibits, programs = _make_base_10_cases()
            programs.update(progs)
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

            raw_good = _pack_zip("sandbox_ok", cases, exhibits, programs)
            res_good = r12.validate_r12_zip_bytes(raw_good, require_course_correction=False)
            self.assertTrue(res_good["ok"], res_good["defects"])
            self.assertEqual(res_good["summary"]["repo_grounded_cases"], 1)

            # Mutating the applied file.edit replacement to fabricated code not matching programs/ must reject
            bad_cases = json.loads(json.dumps(cases))
            bad_cases[0]["messages"][10]["tool_calls"][0]["arguments"]["replacement"] = "return 9999"
            raw_bad = _pack_zip("sandbox_bad", bad_cases, exhibits, programs)
            res_bad = r12.validate_r12_zip_bytes(raw_bad, require_course_correction=False)
            self.assertFalse(res_bad["ok"])
            self.assertIn("does not match packed", res_bad["defects"][0])


if __name__ == "__main__":
    unittest.main()
