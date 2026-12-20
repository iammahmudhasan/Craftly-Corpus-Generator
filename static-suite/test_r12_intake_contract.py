"""Intake contract r12.5-intake/1 at upload. The same fixture runs in scripts/lib/r12-intake.checks.mjs,
so the TypeScript and Python checks must agree case by case."""
import json
import unittest
from pathlib import Path

import r12_intake_contract as ic
import r12_note_fields as nf

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "intake_contract_cases.json").read_text(encoding="utf-8"))
TEXTS = FIXTURE["exhibit_texts"]


class IntakeContractTest(unittest.TestCase):
    def test_fixture_cases(self):
        for row in FIXTURE["cases"]:
            with self.subTest(row["name"]):
                err = ic.validate_intake_case("c-1", row["case"], TEXTS, row["declared"])
                if row["error"] is None:
                    self.assertIsNone(err)
                else:
                    self.assertIsNotNone(err)
                    self.assertIn(row["error"], err)

    def test_manifest_contract(self):
        self.assertIsNone(ic.intake_manifest_error({}))
        self.assertIsNone(ic.intake_manifest_error({"contract": "r12.5-intake/1"}))
        self.assertIn("contract must be", ic.intake_manifest_error({"contract": "r12.5-intake/2"}))

    def test_note_fields_on_contract_cases(self):
        good = [r for r in FIXTURE["cases"] if r["error"] is None and r["declared"]]
        for row in good:
            with self.subTest(row["name"]):
                self.assertIsNone(nf.validate_note_fields("c-1", row["case"], TEXTS, now=0))
        search = next(r["case"] for r in FIXTURE["cases"] if r["name"] == "search ok")
        two = dict(search, answer_span=search["answer_span"] * 2)
        self.assertIn('"one" takes exactly one span', nf.validate_note_fields("c-1", two, TEXTS, now=0))
        unquoted = dict(search, messages=search["messages"][:-1] + [{**search["messages"][-1], "content": "It is 450."}], answer="450")
        self.assertIn("must quote the exhibit text", nf.validate_note_fields("c-1", unquoted, TEXTS, now=0))
        no_status = next(r["case"] for r in FIXTURE["cases"] if r["name"] == "hold relation")
        self.assertIn('needs a tool message with status: "none"', nf.validate_note_fields("c-1", dict(no_status, refusal_kind="empty_return"), TEXTS, now=0))
        self.assertIn("superseded", nf.validate_note_fields("c-1", dict(no_status, refusal_kind="superseded", facts=[]), TEXTS, now=0))
        self.assertIn("status: \"conflict\"", nf.validate_note_fields("c-1", dict(no_status, refusal_kind="conflict"), TEXTS, now=0))


if __name__ == "__main__":
    unittest.main()
