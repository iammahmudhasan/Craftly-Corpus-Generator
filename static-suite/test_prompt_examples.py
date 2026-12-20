"""The example batch in the corpus generator prompt passes the upload validator and the intake contract."""

import json
import tempfile
import unittest
from pathlib import Path

import r12_intake_contract
import r12_validator
from prompt_examples import PROMPT_NAME, example_files, write_example_zip

PROMPT = (Path(__file__).resolve().parent.parent / "public" / PROMPT_NAME).read_text(encoding="utf-8")


class PromptExampleTests(unittest.TestCase):
    def test_example_batch_passes_the_validator(self):
        with tempfile.TemporaryDirectory() as td:
            out = Path(td) / "example.zip"
            write_example_zip(PROMPT, out)
            res = r12_validator.validate_r12_zip_bytes(out.read_bytes())
        self.assertTrue(res["ok"], res["defects"])

    def test_every_behaviour_and_pageless_hold_is_shown(self):
        files = example_files(PROMPT)
        manifest = json.loads(files["manifest.json"])
        self.assertEqual(manifest["contract"], r12_intake_contract.INTAKE_CONTRACT)
        cases = [json.loads(line) for line in files["cases.jsonl"].splitlines() if line.strip()]
        self.assertEqual(len(cases), manifest["case_count"])
        self.assertEqual({c["behaviour"] for c in cases}, set(r12_intake_contract.INTAKE_BEHAVIOURS))
        kinds = {c.get("refusal_kind") for c in cases if c["behaviour"] == "hold_after_search"}
        self.assertTrue({"relation_missing", "empty_return", "tool_error"} <= kinds)
        texts = {p: t for p, t in files.items() if p.startswith("exhibits/")}
        for c in cases:
            ex = {e["exhibit_id"]: texts[e["path"]] for e in c["exhibits"]}
            self.assertIsNone(r12_intake_contract.validate_intake_case(c["case_id"], c, ex, True))


if __name__ == "__main__":
    unittest.main()
