"""Public response redaction and the real GET -> POST -> GET path on a temporary store."""
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import api_adapter as api
from archive_io import canonical_zip
from test_structure import encode, fixture


class ApiAdapterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Path(self.temp.name)

    def test_real_plan_admission_and_retry(self):
        targets = [{"id": "office-roots", "where": {"track": "office"}, "min_roots": 5}]
        status, before = api.handle("GET", self.store, targets=targets)
        self.assertEqual(status, 200)
        self.assertEqual(before["coverage"]["suggested_gaps"][0]["additional_roots"], 5)
        self.assertFalse((self.store / "diversity.sqlite").exists())

        f = fixture()
        c = f["CASES.jsonl"][2]
        c["messages"][0]["content"] = "Explain the deposit policy for composite stone merchandise."
        f[c["ledger_path"]]["obligations"][0]["clause"] = c["messages"][0]["content"]
        raw = canonical_zip(encode(f))
        status, posted = api.handle("POST", self.store, raw=raw, targets=targets)
        self.assertEqual((status, posted["code"]), (201, "screened_candidate"))
        self.assertFalse(posted["training_authorized"])
        self.assertEqual(posted["coverage"]["suggested_gaps"][0]["additional_roots"], 2)
        self.assertEqual(api.handle("GET", self.store, targets=targets)[1]["coverage"], posted["coverage"])
        status, repeated = api.handle("POST", self.store, raw=raw, targets=targets)
        self.assertEqual((status, repeated["code"]), (200, "already_indexed"))
        self.assertEqual(repeated["coverage"], posted["coverage"])

    def test_worker_methods_and_server_media_contract(self):
        self.assertEqual(api.handle("DELETE", self.store)[0], 405)
        self.assertEqual(api.handle("POST", self.store)[0], 400)
        with patch.object(api, "TOTAL", 1):
            self.assertEqual(api.handle("POST", self.store, raw=b"aa")[0], 413)
        status, bad = api.handle("POST", self.store, raw=b"not a ZIP")
        self.assertEqual((status, bad["code"]), (422, "invalid_archive"))
        self.assertIn("coverage", bad)

    def test_diagnose_duplicate_and_near_without_prior_identifiers(self):
        public = {"http_status": 409, "decision": "REJECT", "code": "repeated_workflow", "message": "A case repeats.",
                  "batch_id": "new-batch", "diversity": {
                      "reasons": ["Case belongs to SECRET-archive"],
                      "exact_duplicates": [{"case_id": "my-case", "matches": [
                          {"case_id": "SECRET-case", "batch_id": "SECRET-archive", "reason": "identical visible history and exhibits"},
                          {"case_id": "my-second-case", "batch_id": "new-batch", "reason": "identical visible history and exhibits"}]}],
                      "near_duplicates": [{"case_id": "my-third-case", "matches": [
                          {"case_id": "SECRET-near", "batch_id": "SECRET-archive", "reason": "matching self-contained request wording or numeric template",
                           "user_bigram_jaccard": .97}]}]}}
        with patch.object(api, "screen", return_value=public) as call:
            status, body = api.handle("POST", self.store, raw=b"x", allow_match_ids="false")
            call.assert_called_once_with(b"x", self.store, mode="admit")
            self.assertEqual(status, 409)
            self.assertNotIn("SECRET", json.dumps(body))
            exact = body["overlap"]["exact"][0]
            self.assertEqual(exact["submitted_case_id"], "my-case")
            self.assertEqual(exact["matches"][1]["submitted_peer_case_id"], "my-second-case")
            self.assertEqual(body["overlap"]["near"][0]["matches"][0]["similarity"], {"request": .97})
            privileged = api.handle("POST", self.store, raw=b"x", allow_match_ids=True)[1]
            self.assertEqual(privileged["overlap"]["exact"][0]["matches"][0]["prior_case_id"], "SECRET-case")

    def test_conflicting_role_targets_have_an_independent_reason(self):
        assessment = {"http_status": 422, "decision": "REVIEW", "code": "variation_review", "message": "Review.",
                      "conflict_rows": [{"row_id": "my-row", "case_id": "my-case", "operation": "TRACE"}],
                      "diversity": {"role_conflicts": [{"stored_targets": {"prior-target-hash": "hidden-batch"}}]}}
        with patch.object(api, "screen", return_value=assessment):
            status, body = api.handle("POST", self.store, raw=b"x")
            self.assertEqual((status, body["code"]), (422, "conflicting_role_targets"))
            self.assertEqual(body["role_target_conflict"]["submitted_rows"][0]["row_id"], "my-row")
            self.assertNotIn("hidden-batch", json.dumps(body))
            self.assertNotIn("prior-target-hash", json.dumps(body))
            authorized = api.handle("POST", self.store, raw=b"x", allow_match_ids=True)[1]
            self.assertEqual(authorized["role_target_conflict"]["prior_batch_ids"], ["hidden-batch"])

    def test_actions_and_counts_are_bounded(self):
        result = {"decision": "REVIEW", "http_status": 422, "code": "incomplete_v21", "message": "Source mismatch.",
                  "reasons": ["bytes disagree"] * 20, "events": [
                      {"level": "advisory", "code": "status", "message": "Check the source cue.", "row_id": f"r{i}"} for i in range(20)]}
        with patch.object(api, "screen", return_value=result):
            _, body = api.handle("POST", self.store, raw=b"x")
            w = body["warnings"][0]
            self.assertEqual(w["count"], 20)
            self.assertEqual(len(w["examples"]), 3)
            self.assertEqual(len(body["defects"]), 12)
            self.assertIn("next_action", body)

    def test_coverage_failure_after_commit_preserves_actual_outcome(self):
        result = {"decision": "PASS", "http_status": 201, "code": "screened_candidate", "message": "Accepted."}
        with patch.object(api, "screen", return_value=result), patch.object(api, "snapshot", side_effect=sqlite3.DatabaseError("storage issue")):
            self.assertEqual(api.handle("GET", self.store)[0], 503)
            status, out = api.handle("POST", self.store, raw=b"x")
            self.assertEqual(status, 201)
            self.assertIsNone(out["coverage"])
            self.assertEqual(out["coverage_retry"], "GET /corpus/upload")

    def test_infrastructure_failure_is_private_and_retryable(self):
        with patch.object(api, "screen", side_effect=OSError("secret deployment path")):
            status, out = api.handle("POST", self.store, raw=b"x")
            self.assertEqual((status, out["code"]), (503, "screening_unavailable"))
            self.assertNotIn("secret", json.dumps(out))


if __name__ == "__main__":
    unittest.main()
