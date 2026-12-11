import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

import r12_validator as r12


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
    if cases is None:
        cid = "case_001"
        exhibits = exhibits if exhibits is not None else {
            f"exhibits/{cid}/doc.txt": "রহমান ট্রেডার্স ২০২৫ সালের রিপোর্টে মোট বিক্রয় ১২,৫০০ টাকা উল্লেখ করেছে।\n".encode("utf-8"),
        }
        cases = [
            {
                "case_id": cid,
                "variant_of": None,
                "task": "documents.read",
                "language": "bn",
                "difficulty": 3,
                "messages": [
                    {"role": "user", "content": "২০২৫ সালের রিপোর্টে মোট বিক্রয় কত উল্লেখ আছে?"},
                    {"role": "assistant", "content": "রিপোর্টে মোট বিক্রয় ১২,৫০০ টাকা উল্লেখ আছে।"},
                ],
                "exhibits": [
                    {
                        "exhibit_id": "ex1",
                        "kind": "document",
                        "path": f"exhibits/{cid}/doc.txt",
                        "source_url": None,
                        "retrieved_at": "2026-12-10T00:00:00Z",
                        "licence": "CC-BY-4.0",
                        "first_visible_turn": 1,
                    }
                ],
                "answer": "১২,৫০০ টাকা",
                "check": {"type": "exact", "expected": "১২,৫০০ টাকা"},
                "citations": [
                    {
                        "claim": "মোট বিক্রয় ১২,৫০০ টাকা",
                        "exhibit_id": "ex1",
                        "quote": "মোট বিক্রয় ১২,৫০০ টাকা উল্লেখ করেছে।",
                    }
                ],
                "noise": [],
            }
        ]
    files: dict[str, bytes] = {}
    cases_bytes = ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n").encode("utf-8")
    files["cases.jsonl"] = cases_bytes
    for k, v in (exhibits or {}).items():
        files[k] = v
    for k, v in (programs or {}).items():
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
        "licence": "CC-BY-4.0",
        "case_count": len(cases),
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
    def test_valid_bangla_r12_zip_passes(self) -> None:
        raw = _make_r12_zip_bytes()
        res = r12.validate_r12_zip_bytes(raw)
        self.assertTrue(res["ok"], res.get("defects"))
        self.assertEqual(res["summary"]["case_count"], 1)
        self.assertEqual(res["summary"]["languages"]["bn"], 1)

    def test_program_tests_execute_and_fail_on_mismatch(self) -> None:
        cid = "code_001"
        ex_bytes = b"Requirement: compute fibonacci(6) = 8.\n"
        good_prog = {
            f"programs/{cid}/solution.py": b"def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n",
            f"programs/{cid}/test_solution.py": b"import unittest\nfrom solution import fib\nclass T(unittest.TestCase):\n    def test_fib(self):\n        self.assertEqual(fib(6), 8)\nif __name__ == '__main__':\n    unittest.main()\n",
        }
        cases = [
            {
                "case_id": cid,
                "variant_of": None,
                "task": "code.write",
                "language": "en",
                "difficulty": 2,
                "messages": [
                    {"role": "user", "content": "Write fib(n) returning 8 for n=6."},
                    {"role": "assistant", "content": "Implemented fib(n) iteratively."},
                ],
                "exhibits": [
                    {
                        "exhibit_id": "ex1",
                        "kind": "document",
                        "path": f"exhibits/{cid}/spec.txt",
                        "source_url": None,
                        "retrieved_at": "2026-12-10",
                        "licence": "MIT",
                        "first_visible_turn": 1,
                    }
                ],
                "answer": "8",
                "check": {"type": "program_tests"},
                "citations": [{"claim": "fib(6)=8", "exhibit_id": "ex1", "quote": "compute fibonacci(6) = 8"}],
                "noise": [],
            }
        ]
        good_raw = _make_r12_zip_bytes(cases=cases, exhibits={f"exhibits/{cid}/spec.txt": ex_bytes}, programs=good_prog)
        self.assertTrue(r12.validate_r12_zip_bytes(good_raw)["ok"])

        bad_prog = {
            **good_prog,
            f"programs/{cid}/test_solution.py": b"import unittest\nfrom solution import fib\nclass T(unittest.TestCase):\n    def test_fib(self):\n        self.assertEqual(fib(6), 999)\nif __name__ == '__main__':\n    unittest.main()\n",
        }
        bad_raw = _make_r12_zip_bytes(cases=cases, exhibits={f"exhibits/{cid}/spec.txt": ex_bytes}, programs=bad_prog)
        bad_res = r12.validate_r12_zip_bytes(bad_raw)
        self.assertFalse(bad_res["ok"])
        self.assertTrue(any("failed" in d for d in bad_res["defects"]))

    def test_rejects_padding_bad_citation_nfd_hash_and_duplicates(self) -> None:
        # 1. Missing citation verbatim match
        raw_bad_cit = _make_r12_zip_bytes(
            exhibits={"exhibits/case_001/doc.txt": "এখানে বিক্রয়ের কোনো তথ্য নেই।\n".encode("utf-8")}
        )
        self.assertFalse(r12.validate_r12_zip_bytes(raw_bad_cit)["ok"])

        # 2. Administrative appendix padding
        raw_pad = _make_r12_zip_bytes(
            exhibits={
                "exhibits/case_001/doc.txt": (
                    "মোট বিক্রয় ১২,৫০০ টাকা উল্লেখ করেছে।\n\nAdministrative appendix: repeated filler.\n"
                ).encode("utf-8")
            }
        )
        pad_res = r12.validate_r12_zip_bytes(raw_pad)
        self.assertFalse(pad_res["ok"])
        self.assertIn("Administrative appendix", pad_res["defects"][0])

        # 3. Non-NFC Bangla text (e.g. composition-excluded \u09DF instead of NFC \u09AF\u09BC)
        non_nfc_text = "ম\u09C7\u09BEট বিক্র\u09DF ১২,৫০০ টাকা উল্লেখ করেছে।\n"
        raw_nfd = _make_r12_zip_bytes(exhibits={"exhibits/case_001/doc.txt": non_nfc_text.encode("utf-8")})
        nfd_res = r12.validate_r12_zip_bytes(raw_nfd)
        self.assertFalse(nfd_res["ok"])
        self.assertIn("NFC", nfd_res["defects"][0])

        # 4. SHA-256 mismatch
        raw_bad_sha = _make_r12_zip_bytes(corrupt_hash_path="cases.jsonl")
        sha_res = r12.validate_r12_zip_bytes(raw_bad_sha)
        self.assertFalse(sha_res["ok"])
        self.assertIn("sha256 mismatch", sha_res["defects"][0])

        # 5. Stray file outside layout
        raw_stray = _make_r12_zip_bytes(extra_files={"random.txt": b"oops\n"})
        stray_res = r12.validate_r12_zip_bytes(raw_stray)
        self.assertFalse(stray_res["ok"])
        self.assertIn("layout", stray_res["defects"][0])

        # 6. Directory validator catches duplicate case content across separate batch files
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "b1.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_1"))
            (p / "b2.zip").write_bytes(_make_r12_zip_bytes(batch_id="batch_2"))
            dir_res = r12.validate_r12_path(p)
            self.assertFalse(dir_res["ok"])
            self.assertEqual(dir_res["failed_count"], 1)


if __name__ == "__main__":
    unittest.main()
