"""Attribution cleaning touches what the author wrote and never a page (ADR 0057)."""
import hashlib
import io
import json
import pathlib
import unittest
import zipfile

from r12_attribution import _sanitize_json_value, sanitize_attribution_text, sanitize_r12_attribution_bytes

FIXTURE = json.loads((pathlib.Path(__file__).parent / "fixtures" / "attribution_cases.json").read_text("utf-8"))


def archive(case: dict, page: str) -> bytes:
    files = {"cases.jsonl": json.dumps(case, ensure_ascii=False) + "\n", "exhibits/a/p1.txt": page}
    manifest = {
        "format_version": "r12.1-zip/1",
        "authors": ["Claude Opus"],
        "sha256": {k: hashlib.sha256(v.encode()).hexdigest() for k, v in files.items()},
    }
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, text in {"manifest.json": json.dumps(manifest), **files}.items():
            zf.writestr(name, text)
    return buf.getvalue()


class AttributionTests(unittest.TestCase):
    def test_texts(self) -> None:
        for row in FIXTURE["texts"]:
            with self.subTest(row["in"]):
                self.assertEqual(sanitize_attribution_text(row["in"], row["mode"])[0], row["out"])
                self.assertEqual(sanitize_attribution_text(row["out"], row["mode"]), (row["out"], False))

    def test_the_team_is_not_a_tool(self) -> None:
        tools = [{"name": "Developed by Craftly's Development Team", "purpose": "editing"}, {"name": "Craftly\u2019s Development Team"}, {"name": "human", "purpose": "reviewed"}]
        got, changed = _sanitize_json_value({"tools_used": tools})
        self.assertTrue(changed)
        self.assertEqual([(t["name"], t["purpose"]) for t in got["tools_used"]], [("unrecorded-tool", "editing"), ("unrecorded-tool", "drafting"), ("human", "reviewed")])
        self.assertFalse(_sanitize_json_value(got)[1])

    def test_cases_keep_pages_quotes_and_results(self) -> None:
        for row in FIXTURE["cases"]:
            with self.subTest(row["name"]):
                quote = row["page"][:30]
                case = {
                    "case_id": "a",
                    "exhibits": [{"exhibit_id": "p1", "path": "exhibits/a/p1.txt", "title": "Claude Opus 4.5"}],
                    "answer_span": [{"exhibit_id": "p1", "quote": quote, "char_start": 0, "char_end": 30}],
                    "messages": [
                        {"role": "user", "content": row["user"]},
                        {"role": "tool", "content": row["page"]},
                        {"role": "assistant", "content": row["assistant"]},
                    ],
                }
                cleaned = sanitize_r12_attribution_bytes(archive(case, row["page"]))
                with zipfile.ZipFile(io.BytesIO(cleaned)) as zf:
                    self.assertEqual(zf.read("exhibits/a/p1.txt").decode(), row["page"])
                    got = json.loads(zf.read("cases.jsonl"))
                self.assertEqual(got["messages"][2]["content"], row["expected"])
                self.assertEqual(got["messages"][:2], case["messages"][:2])
                self.assertEqual((got["exhibits"], got["answer_span"]), (case["exhibits"], case["answer_span"]))

    def test_digits_of_a_quoted_page_are_not_mixed_prose(self) -> None:
        import r12_validator as r12

        case = {"answer_span": [{"exhibit_id": "e1", "char_start": 0, "char_end": 23}], "passages": [{"quote": "500"}]}
        quotes = r12._quoted_with_digits(case, {"e1": "The dam opened in 2015."})
        self.assertEqual(quotes.sub(" ", "আছে The dam\nopened in 2015. মোট 500"), "আছে   মোট 500")
        self.assertIsNone(r12._quoted_with_digits({}, {}))

    def test_round_agrees_with_the_exact_replay(self) -> None:
        from r12_grounding import safe_eval_calc

        for expr, want in (("round((6.15 - 4.8) / 4.8 * 100, 2)", 28.12), ("round(2.675, 2)", 2.68), ("round(2.5)", 2.0)):
            self.assertEqual(safe_eval_calc(expr), want)

    def test_people_named_claude_stay_authors(self) -> None:
        got, _ = _sanitize_json_value({"authors": ["Claude Shannon", "Claude Opus 4", "gemini"]})
        self.assertEqual(got["authors"], ["Claude Shannon", "Developed by Craftly's Development Team"])


if __name__ == "__main__":
    unittest.main()
