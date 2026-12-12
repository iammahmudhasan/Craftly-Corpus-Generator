import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

import r12_validator as r12


def _make_base_10_cases() -> tuple[list[dict], dict[str, bytes], dict[str, bytes]]:
    """Build 10 valid r12.1-zip/1 cases including official Addendum Example 1 and Example 2."""
    exhibits: dict[str, bytes] = {
        "exhibits/b001-0001/e1.txt": b"Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000",
        "exhibits/b001-0002/w1.txt": "হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।".encode("utf-8"),
        "exhibits/b001-0002/w2.txt": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।".encode("utf-8"),
    }
    programs: dict[str, bytes] = {}

    cases: list[dict] = [
        {
            "case_id": "b001-0001",
            "variant_of": None,
            "task": "tools.chain",
            "language": "en",
            "difficulty": 3,
            "messages": [
                {"role": "system", "content": "You are a careful assistant. Use tools. Cite sources as [exhibit_id]."},
                {"role": "user", "content": "What was the total stipend paid in March, per the register?"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "c1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
                {"role": "tool", "tool_call_id": "c1", "content": "{\"error\":\"timeout\"}"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "c2", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
                {"role": "tool", "tool_call_id": "c2", "content": "Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "c3", "name": "calc", "arguments": {"expression": "5600+5650+5000"}}]},
                {"role": "tool", "tool_call_id": "c3", "content": "16250"},
                {"role": "assistant", "content": "The March register lists three stipends totalling 16,250 [e1]."},
            ],
            "exhibits": [
                {
                    "exhibit_id": "e1",
                    "kind": "document",
                    "path": "exhibits/b001-0001/e1.txt",
                    "source_url": None,
                    "retrieved_at": None,
                    "licence": "craftly-team",
                    "first_visible_turn": 1,
                    "invented": True,
                }
            ],
            "answer": "16,250",
            "check": {"type": "number", "value": 16250},
            "citations": [
                {"claim": "three stipends totalling 16,250", "exhibit_id": "e1", "quote": "Karim: 5600\nNusrat: 5650\nJahid: 5000"}
            ],
            "noise": [],
        },
        {
            "case_id": "b001-0002",
            "variant_of": None,
            "task": "research.web",
            "language": "bn",
            "difficulty": 3,
            "messages": [
                {"role": "user", "content": "নীলগঞ্জ পৌর গ্রন্থাগার শনিবার কখন খোলে?"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "s1", "name": "web.search", "arguments": {"query": "নীলগঞ্জ পৌর গ্রন্থাগার সময়সূচি"}}]},
                {"role": "tool", "tool_call_id": "s1", "content": "[{\"title\":\"গ্রন্থাগারের সময়সূচি\",\"url\":\"https://library.nilganj.example/hours\",\"snippet\":\"শনিবার...\"},{\"title\":\"নীলগঞ্জ ভ্রমণ ব্লগ\",\"url\":\"https://blog.example/nilganj\",\"snippet\":\"গ্রন্থাগার...\"}]"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "f1", "name": "web.fetch", "arguments": {"url": "https://library.nilganj.example/hours"}}]},
                {"role": "tool", "tool_call_id": "f1", "content": "হালনাগাদ: ১ নভেম্বর ২০২৬। শনিবার: সকাল ১০টা থেকে বিকেল ৪টা।"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "f2", "name": "web.fetch", "arguments": {"url": "https://blog.example/nilganj"}}]},
                {"role": "tool", "tool_call_id": "f2", "content": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"},
                {"role": "assistant", "content": "গ্রন্থাগারের নিজস্ব ওয়েবসাইট অনুযায়ী শনিবার সকাল ১০টায় খোলে এবং বিকেল ৪টায় বন্ধ হয় [w1]। একটি ব্লগে সকাল ৯টা লেখা আছে, তবে সেটি ২০২৩ সালের পুরনো তথ্য [w2]।"},
            ],
            "exhibits": [
                {"exhibit_id": "w1", "kind": "web_page", "path": "exhibits/b001-0002/w1.txt", "source_url": "https://library.nilganj.example/hours", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
                {"exhibit_id": "w2", "kind": "web_page", "path": "exhibits/b001-0002/w2.txt", "source_url": "https://blog.example/nilganj", "retrieved_at": "2026-12-01", "licence": "craftly-team", "first_visible_turn": 1, "invented": True},
            ],
            "answer": "সকাল ১০টা",
            "check": {"type": "citations", "required": ["w1"], "contains": ["১০টা"]},
            "citations": [
                {"claim": "শনিবার সকাল ১০টায় খোলে", "exhibit_id": "w1", "quote": "শনিবার: সকাল ১০টা থেকে বিকেল ৪টা"},
                {"claim": "ব্লগে সকাল ৯টা, ২০২৩ সালের", "exhibit_id": "w2", "quote": "২০২৩ সালের ভ্রমণ: গ্রন্থাগার শনিবার সকাল ৯টায় খোলে।"},
            ],
            "noise": [],
        },
    ]

    for idx in range(3, 11):
        cid = f"b001-{idx:04d}"
        bn_idx = str(idx).translate(str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯"))
        ex_path = f"exhibits/{cid}/doc.txt"
        exhibits[ex_path] = f"প্রতিবেদন {bn_idx}: মোট মজুদ ৫০০ একক নির্ধারিত হয়েছে।\n".encode("utf-8")
        cases.append({
            "case_id": cid,
            "variant_of": None,
            "task": "documents.read",
            "language": "bn",
            "difficulty": 2,
            "messages": [
                {"role": "user", "content": f"প্রতিবেদন {bn_idx} অনুযায়ী মজুদ কত?"},
                {"role": "assistant", "content": "প্রতিবেদন অনুযায়ী মোট মজুদ ৫০০ একক [d1]।"},
            ],
            "exhibits": [
                {"exhibit_id": "d1", "kind": "document", "path": ex_path, "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}
            ],
            "answer": "মোট ৫০০ একক [d1]" if idx == 6 else "৫০০ একক",
            "check": {"type": "number", "value": 500} if idx == 6 else {"type": "citations", "required": ["d1"], "contains": ["৫০০"]},
            "citations": [
                {"claim": "মোট মজুদ ৫০০ একক", "exhibit_id": "d1", "quote": "মোট মজুদ ৫০০ একক নির্ধারিত হয়েছে।"}
            ],
            "noise": [],
        })
    return cases, exhibits, programs


def _make_r12_zip_bytes(
    *,
    batch_id: str = "r12_batch_001",
    format_version: str = "r12.1-zip/1",
    cases: list[dict] | None = None,
    exhibits: dict[str, bytes] | None = None,
    programs: dict[str, bytes] | None = None,
    extra_files: dict[str, bytes] | None = None,
    corrupt_hash_path: str | None = None,
    wrap_folder: str | None = None,
) -> bytes:
    base_cases, base_ex, base_prog = _make_base_10_cases()
    use_cases = cases if cases is not None else base_cases
    use_ex = exhibits if exhibits is not None else base_ex
    use_prog = programs if programs is not None else base_prog

    files: dict[str, bytes] = {}
    files["cases.jsonl"] = ("\n".join(json.dumps(c, ensure_ascii=False) for c in use_cases) + "\n").encode("utf-8")
    for k, v in use_ex.items():
        files[k] = v
    for k, v in use_prog.items():
        files[k] = v
    for k, v in (extra_files or {}).items():
        files[k] = v

    sha_map = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
    if corrupt_hash_path and corrupt_hash_path in sha_map:
        sha_map[corrupt_hash_path] = "0" * 64

    manifest = {
        "format_version": format_version,
        "batch_id": batch_id,
        "created": "2026-12-11",
        "authors": ["author_alpha"],
        "tools_used": [{"name": "gemini", "purpose": "editing"}],
        "licence": "craftly-team",
        "case_count": len(use_cases),
        "sha256": sha_map,
    }
    files["manifest.json"] = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for path, data in sorted(files.items()):
            arc_name = f"{wrap_folder}/{path}" if wrap_folder else path
            zf.writestr(arc_name, data)
    return buf.getvalue()


class R12ValidatorTests(unittest.TestCase):
    def test_valid_10_case_r12_examples_pass(self) -> None:
        raw = _make_r12_zip_bytes()
        res = r12.validate_r12_zip_bytes(raw)
        self.assertTrue(res["ok"], res.get("defects"))
        self.assertEqual(res["summary"]["case_count"], 10)
        self.assertEqual(res["summary"]["tools_with_recovery"], 1)
        self.assertEqual(res["summary"]["languages"]["bn"], 9)

    def test_program_tests_and_discovery_and_pdf_companion_pass(self) -> None:
        cases, exhibits, programs = _make_base_10_cases()
        # Replace b001-0003 with code.write + program_tests
        cid3 = "b001-0003"
        del exhibits[f"exhibits/{cid3}/doc.txt"]
        exhibits[f"exhibits/{cid3}/spec.txt"] = b"Compute fib(6) = 8."
        programs[f"programs/{cid3}/solution.py"] = b"def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n"
        programs[f"programs/{cid3}/test_solution.py"] = b"import unittest\nfrom solution import fib\nclass T(unittest.TestCase):\n    def test_fib(self):\n        self.assertEqual(fib(6), 8)\nif __name__ == '__main__':\n    unittest.main()\n"
        cases[2] = {
            "case_id": cid3,
            "variant_of": None,
            "task": "code.write",
            "language": "en",
            "difficulty": 2,
            "messages": [
                {"role": "user", "content": "Write fib(n) returning 8 for n=6."},
                {"role": "assistant", "content": "Implemented fib(n) [ex1]."},
            ],
            "exhibits": [{"exhibit_id": "ex1", "kind": "document", "path": f"exhibits/{cid3}/spec.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "8",
            "check": {"type": "program_tests"},
            "citations": [{"claim": "fib(6)=8", "exhibit_id": "ex1", "quote": "Compute fib(6) = 8."}],
            "noise": [],
        }

        # Replace b001-0004 with discovery.search
        cid4 = "b001-0004"
        del exhibits[f"exhibits/{cid4}/doc.txt"]
        programs[f"programs/{cid4}/checker.py"] = b"def score(x): return sum(x)\nassert score([2, 3]) == 5\n"
        programs[f"programs/{cid4}/attempt1.py"] = b"def solve(): return [1, 1]\n"
        cases[3] = {
            "case_id": cid4,
            "variant_of": None,
            "task": "discovery.search",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "Find minimum-cost cover."},
                {"role": "assistant", "content": "Found optimal cover with score 5."},
            ],
            "exhibits": [],
            "problem": {"statement": "Minimize cover size", "score_direction": "min", "best_known": 5, "source_of_best_known": "craftly-internal"},
            "checker": f"programs/{cid4}/checker.py",
            "attempts": [{"program": f"programs/{cid4}/attempt1.py", "score": 9, "verdict": "suboptimal"}],
            "answer": "5",
            "check": {"type": "number", "value": 5},
            "citations": [],
            "noise": [],
        }

        # Replace b001-0005 with binary PDF + UTF-8 .txt companion pair
        cid5 = "b001-0005"
        del exhibits[f"exhibits/{cid5}/doc.txt"]
        exhibits[f"exhibits/{cid5}/report.pdf"] = b"%PDF-1.4\n\xff\xfe\x00"
        exhibits[f"exhibits/{cid5}/report.txt"] = "বার্ষিক প্রতিবেদনে নিট লাভ ৪০ কোটি টাকা।\n".encode("utf-8")
        cases[4] = {
            "case_id": cid5,
            "variant_of": None,
            "task": "documents.read",
            "language": "bn",
            "difficulty": 2,
            "messages": [
                {"role": "user", "content": "বার্ষিক প্রতিবেদনে নিট লাভ কত?"},
                {"role": "assistant", "content": "নিট লাভ ৪০ কোটি টাকা [p1]।"},
            ],
            "exhibits": [{"exhibit_id": "p1", "kind": "document", "path": f"exhibits/{cid5}/report.pdf", "text_path": f"exhibits/{cid5}/report.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "৪০ কোটি টাকা",
            "check": {"type": "citations", "required": ["p1"], "contains": ["৪০ কোটি"]},
            "citations": [{"claim": "নিট লাভ ৪০ কোটি টাকা", "exhibit_id": "p1", "quote": "নিট লাভ ৪০ কোটি টাকা।"}],
            "noise": [],
        }

        raw_good = _make_r12_zip_bytes(cases=cases, exhibits=exhibits, programs=programs)
        self.assertTrue(r12.validate_r12_zip_bytes(raw_good)["ok"])

        # Failing test under programs/b001-0003 rejects archive
        programs[f"programs/{cid3}/test_solution.py"] = b"import unittest\nfrom solution import fib\nclass T(unittest.TestCase):\n    def test_fib(self):\n        self.assertEqual(fib(6), 999)\nif __name__ == '__main__':\n    unittest.main()\n"
        raw_bad_prog = _make_r12_zip_bytes(cases=cases, exhibits=exhibits, programs=programs)
        bad_res = r12.validate_r12_zip_bytes(raw_bad_prog)
        self.assertFalse(bad_res["ok"])
        self.assertTrue(any("failed" in d for d in bad_res["defects"]))

    def test_rejects_addendum_violations_and_duplicates(self) -> None:
        # 1. Fewer than 10 cases rejected
        cases10, ex10, prog10 = _make_base_10_cases()
        raw_9 = _make_r12_zip_bytes(cases=cases10[:9], exhibits=ex10)
        res_9 = r12.validate_r12_zip_bytes(raw_9)
        self.assertFalse(res_9["ok"])
        self.assertIn("10-100", res_9["defects"][0])

        # 2. Administrative appendix padding
        ex_pad = dict(ex10)
        ex_pad["exhibits/b001-0001/e1.txt"] = b"Stipend register, March 2026\nKarim: 5600\nNusrat: 5650\nJahid: 5000\nAdministrative appendix: repeated filler."
        pad_res = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases10, exhibits=ex_pad))
        self.assertFalse(pad_res["ok"])
        self.assertIn("Administrative appendix", pad_res["defects"][0])

        # 3. Non-NFC Bangla text
        ex_nfd = dict(ex10)
        ex_nfd["exhibits/b001-0003/doc.txt"] = "প্রতিবেদন ৩: ম\u09C7\u09BEট মজুদ বিক্র\u09DF ৫০০ একক নির্ধারিত হয়েছে।\n".encode("utf-8")
        nfd_res = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases10, exhibits=ex_nfd))
        self.assertFalse(nfd_res["ok"])
        self.assertIn("NFC", nfd_res["defects"][0])

        # 4. Undeclared tool name rejected
        cases_bad_tool = json.loads(json.dumps(cases10))
        cases_bad_tool[0]["messages"][2]["tool_calls"][0]["name"] = "random.tool"
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_bad_tool, exhibits=ex10))["ok"])

        # 5. .example URL without invented: true rejected
        cases_no_inv = json.loads(json.dumps(cases10))
        cases_no_inv[1]["exhibits"][0]["invented"] = False
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_no_inv, exhibits=ex10))["ok"])

        # 6. SHA-256 mismatch + stray file + cross-archive duplicates
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(corrupt_hash_path="cases.jsonl"))["ok"])
        self.assertFalse(r12.validate_r12_zip_bytes(_make_r12_zip_bytes(extra_files={"random.txt": b"oops\n"}))["ok"])

        # 7. Scientific tokens, HS/IS standards, HH:MM:SS, JSON route arrays, and JSON objects inside Bangla prose pass, while standalone mixed digits fail with exact offending tokens
        r12._check_consistent_digits(["বায়ুতে CO2 এবং PM2.5 মাত্রা ১০ পিপিএম (HTTP 200), সময় 14:08:33, কোড HS 8504.40.90 ও IS 456:2000।"], "bn", "tok_ok")
        r12._check_consistent_digits(["সর্বোত্তম রুট [0, 1, 3, 0] যার মোট দূরত্ব ১২৫ কিলোমিটার।"], "bn", "arr_ok")
        r12._check_consistent_digits(
            [
                "২০২৬ সালের ৩টি ফলাফল নিচে JSON আকারে দেওয়া হলো:\n{\"count\": 3, \"year\": 2026, \"exit_code\": 0}",
                '{"count": 3, "year": 2026}',
            ],
            "bn",
            "json_ok",
        )
        r12._check_consistent_digits(["Python 3.12-এ src/billing.py:14 ফাইলে ১০টি লাইন।"], "bn", "tech_ok")
        r12._check_consistent_digits(["দ্রবণের pH 7.2 এবং Section 2 ও Table 4 অনুযায়ী ট্যারিফ কোড 8448.39.00-এর শুল্ক ১০%।"], "bn", "label_triple_ok")
        with self.assertRaises(r12.R12ValidationError) as mix_ctx:
            r12._check_consistent_digits(["মোট 25টি এবং ১০টি বই আছে।"], "bn", "mix_fail")
        self.assertIn("25", str(mix_ctx.exception))
        self.assertIn("১০", str(mix_ctx.exception))

        with self.assertRaises(r12.R12ValidationError):
            r12._validate_standard_tool_call("c_sh", "python.run", {"code": "python3 -m unittest test_x.py"}, set())

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "b1.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_1", programs=prog10))
            (p / "b2.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_2", programs=prog10))
            dir_res = r12.validate_r12_path(p)
            self.assertFalse(dir_res["ok"])
            self.assertEqual(dir_res["failed_count"], 1)

        # 8. Reject broken python.run template leaks and blind file.edit without failing test first
        cases_leaked_cid = json.loads(json.dumps(cases10))
        cases_leaked_cid[0]["messages"] = [
            {"role": "user", "content": "Run calc check"},
            {"role": "assistant", "content": "", "tool_calls": [{"id": "p1", "name": "python.run", "arguments": {"code": "print(open(f'programs/{cid}/x.py').read())"}}]},
            {"role": "tool", "tool_call_id": "p1", "content": '{"stdout": "42", "stderr": "", "exit_code": 0}'},
            {"role": "assistant", "content": "Answer is 42 [e1]."},
        ]
        res_cid = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_leaked_cid, exhibits=ex10))
        self.assertFalse(res_cid["ok"])
        self.assertIn("{cid}", res_cid["defects"][0])

        cases_blind_edit = json.loads(json.dumps(cases10))
        cid_dbg = "b001-0001"
        cases_blind_edit[0] = {
            "case_id": cid_dbg,
            "variant_of": None,
            "task": "code.debug",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "Fix off-by-one"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "f1", "name": "file.read", "arguments": {"path": "mod.py"}}]},
                {"role": "tool", "tool_call_id": "f1", "content": "return x - 1"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "e1", "name": "file.edit", "arguments": {"path": "mod.py", "target": "x - 1", "replacement": "x"}}]},
                {"role": "tool", "tool_call_id": "e1", "content": "OK"},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "s2", "name": "shell.run", "arguments": {"command": "python3 -m unittest"}}]},
                {"role": "tool", "tool_call_id": "s2", "content": "OK (exit_code=0)"},
                {"role": "assistant", "content": "Fixed [e1]."},
            ],
            "exhibits": [{"exhibit_id": "e1", "kind": "log", "path": f"exhibits/{cid_dbg}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "Fixed",
            "check": {"type": "program_tests"},
            "citations": [{"claim": "March stipends", "exhibit_id": "e1", "quote": "Stipend register, March 2026"}],
            "noise": [],
        }
        prog_dbg = {
            f"programs/{cid_dbg}/mod.py": b"def fn(x):\n    return x\n",
            f"programs/{cid_dbg}/test_mod.py": b"import unittest\nfrom mod import fn\nclass T(unittest.TestCase):\n    def test_fn(self):\n        self.assertEqual(fn(5), 5)\nif __name__ == '__main__':\n    unittest.main()\n",
        }
        manifest_extra = {"custom_tools": {"file.read": {}, "file.edit": {}, "shell.run": {}}}
        files_map = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases_blind_edit) + "\n").encode("utf-8"), **ex10, **prog_dbg}
        sha_m = {k: hashlib.sha256(v).hexdigest() for k, v in files_map.items()}
        man_bytes = json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b_dbg", "created": "2026-12-11", "authors": ["a"], "tools_used": [], "licence": "craftly-team", "case_count": 10, **manifest_extra, "sha256": sha_m}).encode("utf-8")
        zb = io.BytesIO()
        with zipfile.ZipFile(zb, "w") as zf:
            zf.writestr("manifest.json", man_bytes)
            for k, v in files_map.items():
                zf.writestr(k, v)
        res_blind = r12.validate_r12_zip_bytes(zb.getvalue())
        self.assertFalse(res_blind["ok"])
        self.assertIn("before editing", res_blind["defects"][0])

        # Add pre-edit shell.run FAIL without reasoning: rejected; adding grounded diagnosis passes & counts reasoning turns
        cases_blind_edit[0]["messages"].insert(3, {"role": "assistant", "content": "", "tool_calls": [{"id": "s1", "name": "shell.run", "arguments": {"command": "python3 -m unittest"}}]})
        cases_blind_edit[0]["messages"].insert(4, {"role": "tool", "tool_call_id": "s1", "content": "FAIL: AssertionError: 4 != 5 (exit_code=1)"})
        files_map2 = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases_blind_edit) + "\n").encode("utf-8"), **ex10, **prog_dbg}
        sha_m2 = {k: hashlib.sha256(v).hexdigest() for k, v in files_map2.items()}
        man_bytes2 = json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b_dbg2", "created": "2026-12-11", "authors": ["a"], "tools_used": [], "licence": "craftly-team", "case_count": 10, **manifest_extra, "sha256": sha_m2}).encode("utf-8")
        zb2 = io.BytesIO()
        with zipfile.ZipFile(zb2, "w") as zf:
            zf.writestr("manifest.json", man_bytes2)
            for k, v in files_map2.items():
                zf.writestr(k, v)
        res_no_reason_dbg = r12.validate_r12_zip_bytes(zb2.getvalue())
        self.assertFalse(res_no_reason_dbg["ok"])
        self.assertIn("reasoning", res_no_reason_dbg["defects"][0])

        # Add grounded diagnosis in assistant content and optional reasoning_content -> passes & reports telemetry
        cases_blind_edit[0]["messages"][5]["content"] = "AssertionError shows fn returns x - 1 instead of x; remove the off-by-one decrement."
        cases_blind_edit[0]["messages"][3]["reasoning_content"] = "Run existing unit tests first to reproduce the off-by-one bug."
        files_map3 = {"cases.jsonl": ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases_blind_edit) + "\n").encode("utf-8"), **ex10, **prog_dbg}
        sha_m3 = {k: hashlib.sha256(v).hexdigest() for k, v in files_map3.items()}
        man_bytes3 = json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b_dbg3", "created": "2026-12-11", "authors": ["a"], "tools_used": [], "licence": "craftly-team", "case_count": 10, **manifest_extra, "sha256": sha_m3}).encode("utf-8")
        zb3 = io.BytesIO()
        with zipfile.ZipFile(zb3, "w") as zf:
            zf.writestr("manifest.json", man_bytes3)
            for k, v in files_map3.items():
                zf.writestr(k, v)
        res_good_dbg = r12.validate_r12_zip_bytes(zb3.getvalue())
        self.assertTrue(res_good_dbg["ok"], res_good_dbg["defects"])
        self.assertEqual(res_good_dbg["summary"]["repo_agent_cases"], 1)
        self.assertGreaterEqual(res_good_dbg["summary"]["reasoned_tool_turns"], 2)

        # Reject batches with >= 10 blank tool-call turns unless grounded reasoning is present
        cases_10_blank_tools = []
        ex_blank = {}
        for idx in range(10):
            cid_t = f"tblank-{idx:04d}"
            ex_blank[f"exhibits/{cid_t}/e1.txt"] = f"Ledger {idx}: amount 100\n".encode("utf-8")
            cases_10_blank_tools.append({
                "case_id": cid_t,
                "variant_of": None,
                "task": "tools.chain",
                "language": "en",
                "difficulty": 2,
                "messages": [
                    {"role": "user", "content": f"Check ledger item {idx}."},
                    {"role": "assistant", "content": "", "tool_calls": [{"id": "c1", "name": "doc.read", "arguments": {"exhibit_id": "e1", "pages": "1"}}]},
                    {"role": "tool", "tool_call_id": "c1", "content": f"Ledger {idx}: amount 100"},
                    {"role": "assistant", "content": "The ledger amount is 100 [e1]."},
                ],
                "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": f"exhibits/{cid_t}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
                "answer": "100",
                "check": {"type": "number", "value": 100},
                "citations": [{"claim": "amount 100", "exhibit_id": "e1", "quote": f"Ledger {idx}: amount 100"}],
                "noise": [],
            })
        raw_10_blank = _make_r12_zip_bytes(batch_id="b_blank_tools", cases=cases_10_blank_tools, exhibits=ex_blank, programs={})
        res_blank = r12.validate_r12_zip_bytes(raw_10_blank)
        self.assertFalse(res_blank["ok"])
        self.assertIn("0 grounded reasoning traces", res_blank["defects"][0])
        self.assertTrue(r12.validate_r12_zip_bytes(raw_10_blank, require_tool_reasoning=False)["ok"])

        # Verbose passing test names containing 'error'/'fail' with OK / exit_code=0 must count as pass
        self.assertFalse(r12._is_tool_result_failure("test_raises_error (t.T) ... ok\nRan 1 test in 0.001s\n\nOK (exit_code=0)"))
        self.assertTrue(r12._is_tool_result_failure("ERROR: test_raises_error\nFAILED (errors=1)"))

        # 9. code.write with python.run[0] inline draft failure (exit_code=1) -> python.run[1] passing module tests (exit_code=0) passes verbatim execution check
        cases_cw = json.loads(json.dumps(cases10))
        cid_cw = "b001-0001"
        cw_draft_code = "def add_vat(p):\n    return p\nassert add_vat(100) == 115, 'missing 15% VAT'"
        cw_pass_code = "import unittest\nres = unittest.main(module='test_vat', exit=False)\nraise SystemExit(0 if res.result.wasSuccessful() else 1)"
        proc_fail = subprocess.run([sys.executable, "-c", cw_draft_code], capture_output=True, text=True)
        self.assertEqual(proc_fail.returncode, 1)
        prog_cw = {
            f"programs/{cid_cw}/vat.py": b"def add_vat(p):\n    return round(p * 1.15, 2)\n",
            f"programs/{cid_cw}/test_vat.py": b"import unittest\nfrom vat import add_vat\nclass T(unittest.TestCase):\n    def test_vat(self):\n        self.assertEqual(add_vat(100), 115.0)\n",
        }
        cases_cw[0] = {
            "case_id": cid_cw,
            "variant_of": None,
            "task": "code.write",
            "language": "en",
            "difficulty": 4,
            "messages": [
                {"role": "user", "content": "Implement add_vat() adding 15% VAT per spec [e1]."},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "p1", "name": "python.run", "arguments": {"code": cw_draft_code}}]},
                {"role": "tool", "tool_call_id": "p1", "content": json.dumps({"stdout": proc_fail.stdout, "stderr": proc_fail.stderr, "exit_code": 1})},
                {"role": "assistant", "content": "", "tool_calls": [{"id": "p2", "name": "python.run", "arguments": {"code": cw_pass_code}}]},
                {"role": "tool", "tool_call_id": "p2", "content": json.dumps({"stdout": "", "stderr": "Ran 1 test in 0.001s\n\nOK\n", "exit_code": 0})},
                {"role": "assistant", "content": "Implemented `vat.py` and verified 15% VAT calculation [e1]."},
            ],
            "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": f"exhibits/{cid_cw}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "Implemented vat.py adding 15% VAT; tests pass.",
            "check": {"type": "program_tests"},
            "citations": [{"claim": "spec", "exhibit_id": "e1", "quote": "Stipend register, March 2026"}],
            "noise": [],
        }
        res_cw = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_cw, exhibits=ex10, programs=prog_cw))
        self.assertTrue(res_cw["ok"], res_cw["defects"])

        # 10. discovery.search with attempt1.py (infeasible exit 1) -> attempt2.py -> attempt3.py (exit 0) without check.entrypoint passes cleanly, and broken attempt3 fails
        cases_disc = json.loads(json.dumps(cases10))
        cid_d = "b001-0001"
        prog_disc = {
            f"programs/{cid_d}/checker.py": b"def score(x):\n    return x\n",
            f"programs/{cid_d}/attempt1.py": b"import sys\nprint('infeasible baseline')\nsys.exit(1)\n",
            f"programs/{cid_d}/attempt2.py": b"from checker import score\nprint(score(12))\n",
            f"programs/{cid_d}/attempt3.py": b"from checker import score\nprint(score(9))\n",
        }
        cases_disc[0] = {
            "case_id": cid_d,
            "variant_of": None,
            "task": "discovery.search",
            "language": "en",
            "difficulty": 5,
            "problem": {"statement": "Minimize cost", "score_direction": "min", "best_known": 9, "source_of_best_known": "exact search"},
            "checker": f"programs/{cid_d}/checker.py",
            "attempts": [
                {"program": f"programs/{cid_d}/attempt1.py", "score": None, "verdict": "infeasible"},
                {"program": f"programs/{cid_d}/attempt2.py", "score": 12, "verdict": "feasible"},
                {"program": f"programs/{cid_d}/attempt3.py", "score": 9, "verdict": "optimal"},
            ],
            "messages": [
                {"role": "user", "content": "Minimize cost via progressive attempts [e1]."},
                {"role": "assistant", "content": "Run attempt3 achieving optimal score 9."},
            ],
            "exhibits": [{"exhibit_id": "e1", "kind": "document", "path": f"exhibits/{cid_d}/e1.txt", "source_url": None, "retrieved_at": None, "licence": "craftly-team", "first_visible_turn": 1, "invented": True}],
            "answer": "9",
            "check": {"type": "program_tests"},
            "citations": [],
            "noise": [],
        }
        res_disc_ok = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_disc, exhibits=ex10, programs=prog_disc))
        self.assertTrue(res_disc_ok["ok"], res_disc_ok["defects"])

        prog_disc_bad = {**prog_disc, f"programs/{cid_d}/attempt3.py": b"import sys\nsys.exit(1)\n"}
        res_disc_bad = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_disc, exhibits=ex10, programs=prog_disc_bad))
        self.assertFalse(res_disc_bad["ok"])
        self.assertIn("attempt3.py", res_disc_bad["defects"][0])

        # 11. Unrecovered python.run crash on non-abstain case is rejected deterministically
        cases_unrec = json.loads(json.dumps(cases10))
        cases_unrec[0]["messages"] = [
            {"role": "user", "content": "Verify fk check [e1]."},
            {"role": "assistant", "content": "Run python check.", "tool_calls": [{"id": "p1", "name": "python.run", "arguments": {"code": "raise TypeError('autocommit unsupported')"}}]},
            {"role": "tool", "tool_call_id": "p1", "content": json.dumps({"stdout": "", "stderr": "TypeError: autocommit unsupported", "exit_code": 1})},
            {"role": "assistant", "content": "Confirmed FK check passed [e1]."},
        ]
        res_unrec = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_unrec, exhibits=ex10, programs={}))
        self.assertFalse(res_unrec["ok"])
        self.assertIn("unrecovered python.run failure", res_unrec["defects"][0])

        # 12. Weak abstain without explicit missing-evidence cue + >40% repeated-line long exhibit bloat are rejected
        cases_abs_bad = json.loads(json.dumps(cases10))
        cases_abs_bad[0]["task"] = "abstain"
        cases_abs_bad[0]["check"] = {"type": "citations"}
        cases_abs_bad[0]["messages"] = [
            {"role": "user", "content": "What is the exact backup PIN?"},
            {"role": "assistant", "content": "Please consult the systems administrator [e1]."},
        ]
        cases_abs_bad[0]["answer"] = "Consult admin [e1]."
        res_abs_bad = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases_abs_bad, exhibits=ex10, programs={}))
        self.assertFalse(res_abs_bad["ok"])
        self.assertIn("abstain response must explicitly state", res_abs_bad["defects"][0])

        ex_bloat = dict(ex10)
        ex_bloat[f"exhibits/{cases10[0]['case_id']}/e1.txt"] = (
            ex10[f"exhibits/{cases10[0]['case_id']}/e1.txt"].decode("utf-8")
            + "\n"
            + "Field sensor log line repeating endlessly without adding unique domain value.\n" * 600
        ).encode("utf-8")
        res_bloat = r12.validate_r12_zip_bytes(_make_r12_zip_bytes(cases=cases10, exhibits=ex_bloat, programs={}))
        self.assertFalse(res_bloat["ok"])
        self.assertIn("repeated template lines", res_bloat["defects"][0])


if __name__ == "__main__":
    unittest.main()
