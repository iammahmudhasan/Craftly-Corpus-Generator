import copy
import hashlib
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

from diversity import assess_archive


def sha(value):
    return hashlib.sha256(value.encode()).hexdigest()


def case(cid, request, source=None, *, parent=None, family="banking", answer="Done.", work=None,
         authority="signed", literal=None):
    members = {}
    row = {"id": cid, "family": family, "parent_case_id": parent,
           "variant_relation": "equivalent_request" if parent else "primary",
           "messages": [{"role": "user", "content": request}, {"role": "assistant", "content": answer}],
           "exhibits": [], "workplace": work or {}, "ledger_path": None}
    if source is not None:
        path = f"cases/{cid}/exhibits/report.txt"
        members[path] = source.encode()
        row["exhibits"].append({"id": "E1", "path": path, "title": "Report",
                                "kind": "record", "sha256": sha(source), "first_visible_turn": 1,
                                "authority": authority})
    if literal is not None:
        path = f"cases/{cid}/ledger.json"
        members[path] = json.dumps({"obligations": [{"kind": "exact_content", "clause": literal}]}).encode()
        row["ledger_path"] = path
    return row, members


class DiversityTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "index.db"

    def assess(self, batch, *items, mode="admit", roles=(), digest=None):
        members = {}
        for _, data in items:
            members.update(data)
        return assess_archive(self.path, archive_sha256=digest or sha(batch), batch_id=batch,
                              cases=[c for c, _ in items], members=members, mode=mode, role_pairs=roles)

    def test_check_is_read_only_and_retry_is_idempotent(self):
        c = case("A.1", "Reconcile July debits to the signed closing balance.")
        self.assertEqual(self.assess("A", c, mode="check")["decision"], "PASS")
        self.assertFalse(self.path.exists())
        first = self.assess("A", c)
        self.assertTrue(first["committed"])
        second = self.assess("A", c)
        self.assertEqual((second["decision"], second["idempotent"], second["committed"], second["registered_as"]),
                         ("PASS", True, False, "admit"))
        self.assertEqual(second["metrics"]["before"]["independent_roots"], 1)
        self.assertEqual(self.assess("A", c, digest=sha("repack"))["decision"], "CONFLICT")
        self.assertEqual(self.assess("B", c, digest=sha("A"))["decision"], "CONFLICT")
        self.assertEqual(self.assess("A", case("A.1", "Completely different."))["decision"], "CONFLICT")
        self.assertEqual(self.assess("B", c, mode="baseline")["decision"], "CONFLICT")

    def test_cross_archive_and_within_archive_duplicates(self):
        c = case("A1", "Reconcile the  July report.", "Revenue 73", answer="Answer one.")
        self.assess("A", c)
        renamed = case("B1", "reconcile the July report.", "Revenue 73", family="new label", answer="Answer two.")
        hit = self.assess("B", renamed)
        self.assertEqual(hit["decision"], "REJECT")
        self.assertFalse(hit["committed"])
        self.assertEqual(hit["exact_duplicates"][0]["matches"][0]["batch_id"], "A")
        self.assertEqual(hit["metrics"]["projected"]["unique_root_fraction"], .5)
        original = case("C1", "Draft the compliance attestation.")
        clone = case("C2", "Draft the compliance attestation.")
        hit = self.assess("C", original, clone)
        self.assertEqual(hit["decision"], "REJECT")
        self.assertEqual(hit["exact_duplicates"][0]["matches"][0]["case_id"], "C1")
        self.assertEqual(hit["metrics"]["before"]["archives"], 1)

    def test_linked_variants_and_exact_copy_contrasts(self):
        a = case("R", "Reply exactly with `AbC`.", literal="AbC")
        b = case("V", "Reply exactly with `abc`.", parent="R", literal="abc")
        c = case("W", "Reply exactly with `A  BC`.", parent="R", literal="A  BC")
        r = self.assess("Series", a, b, c)
        self.assertEqual(r["decision"], "PASS")
        self.assertEqual(r["metrics"]["projected"]["independent_roots"], 1)
        self.assertEqual(r["metrics"]["projected"]["linked_variants"], 2)
        self.assertEqual(self.assess("Clone", case("D", "Reply exactly with `abc`."))["decision"], "REJECT")

    def test_same_raw_input_cannot_evade_with_changed_literal_metadata(self):
        self.assess("A", case("A.1", "Supply the name Zephyr.", literal="Zephyr"))
        r = self.assess("B", case("B.1", "Supply the name Zephyr."))
        self.assertEqual(r["decision"], "REJECT")

    def test_ledger_literals_keep_case_and_internal_whitespace(self):
        a = case("A.1", "Give the code Blue   key please.", literal="Blue   key")
        b = case("A.2", "Give the code blue key please.", parent="A.1", literal="blue key")
        c = case("A.3", "Give the code Cafe\u0301 please.", parent="A.1", literal="Cafe\u0301")
        d = case("A.4", "Give the code Café please.", parent="A.1", literal="Café")
        self.assertEqual(self.assess("A", a, b, c, d)["decision"], "PASS")

    def test_near_duplicate_numeric_substitution_and_bangla(self):
        work = {"trigger": "quarterly branch solvency audit", "needed_deliverable": "compare threshold to portfolio ratio"}
        a = case("A", "ঋণের নথিতে মোট ৪২ লাখ টাকার বিপরীতে প্রয়োজনীয় জামানত কত হিসাব করুন।",
                 "শাখার হিসাব অনুসারে জমার পরিমাণ ছিল ৪২ লাখ টাকা।", work=work)
        b = case("B", "ঋণের নথিতে মোট ৮৫ লাখ টাকার বিপরীতে প্রয়োজনীয় জামানত কত হিসাব করুন।",
                 "শাখার হিসাব অনুসারে জমার পরিমাণ ছিল ৮৫ লাখ টাকা।", work=work)
        self.assess("A", a)
        r = self.assess("B", b)
        self.assertEqual(r["decision"], "REVIEW")
        self.assertFalse(r["committed"])
        self.assertEqual(r["near_duplicates"][0]["matches"][0]["user_bigram_jaccard"], 1.0)

    def test_within_batch_near_distinct_roots_and_expected_siblings(self):
        q = "Compare every Osprey branch deposit balance against the signed February cut-off."
        a = case("A", q, "The ceiling for February is twelve thousand bank units after reclassification.")
        b = case("B", q.replace("Osprey", "Kestrel"), "The ceiling for February is twelve thousand bank units after reclassification.")
        self.assertEqual(self.assess("First", a, b)["decision"], "REVIEW")
        b[0].update(parent_case_id="A", variant_relation="placebo")
        self.assertEqual(self.assess("First", a, b)["decision"], "PASS")

    def test_generic_request_and_domain_do_not_imply_same_bank_workflow(self):
        q = ("Please review the attached bank report, identify the material issue described in it, "
             "and explain your next step using the records supplied.")
        deposit = case("A", q, "Reconcile the dormant deposit register against suspense ledger reversals.")
        board = case("B", q, "Identify the governing approval authority for director recusals at a credit committee.")
        self.assess("A", deposit)
        r = self.assess("B", board)
        self.assertEqual(r["decision"], "PASS")
        self.assertEqual(r["metrics"]["projected"]["declared_root_families"], 1)

    def test_previous_assistant_evidence_and_document_authority_distinguish_inputs(self):
        q = "Use the corrected threshold and identify eligible payments."
        a = case("A", q, "The limit for employer disbursements is 42 units.", authority="board")
        b = case("B", q, "The limit for employer disbursements is 42 units.", authority="draft")
        for item, limit in ((a, 35), (b, 42)):
            item[0]["messages"].insert(0, {"role": "assistant", "content": f"The corrected threshold is {limit}."})
            item[0]["messages"].insert(0, {"role": "user", "content": "Read the amendment."})
        self.assess("A", a)
        self.assertEqual(self.assess("B", b)["exact_duplicates"], [])

    def test_baseline_indexes_collisions_and_admit_rechecks_inventory(self):
        a = case("A", "Check overdue VAT invoices.")
        b = case("B", "Check overdue VAT invoices.")
        c = case("C", "Check overdue VAT invoices.")
        self.assertEqual(self.assess("C", c, mode="check")["decision"], "PASS")
        self.assess("A", a, mode="baseline")
        historical = self.assess("B", b, mode="baseline")
        self.assertTrue(historical["committed"])
        self.assertEqual(historical["decision"], "REJECT")
        replay = self.assess("B", b)
        self.assertTrue(replay["idempotent"])
        self.assertFalse(replay["committed"])
        self.assertEqual(replay["registered_as"], "baseline")
        self.assertEqual(self.assess("C", c)["decision"], "REJECT")
        fresh = self.assess("D", case("D", "Compute the shortest legal delivery route."))
        self.assertEqual(fresh["decision"], "PASS")
        self.assertEqual(fresh["metrics"]["before"]["unique_root_fraction"], .5)
        self.assertGreater(fresh["metrics"]["projected"]["unique_root_fraction"], .5)

    def test_conflicting_role_targets_and_reuse(self):
        one = (sha("input"), sha("target1"))
        two = (sha("input"), sha("target2"))
        self.assess("A", case("A", "Find all declined transfers."), roles=[one])
        hit = self.assess("B", case("B", "Calculate curvature of a curve."), roles=[two])
        self.assertEqual(hit["decision"], "REVIEW")
        self.assertEqual(hit["role_conflicts"][0]["stored_targets"], {one[1]: "A"})
        hit = self.assess("B", case("B", "Calculate curvature of a curve."), roles=[one, one])
        self.assertTrue(hit["committed"])
        hit = self.assess("C", case("C", "Choose a committee quorum."), roles=[one, two], mode="baseline")
        self.assertTrue(hit["committed"])
        self.assertEqual(hit["decision"], "REVIEW")
        hit = self.assess("D", case("D", "Translate the Mandarin clause."), roles=[one])
        self.assertEqual(hit["decision"], "REVIEW")
        self.assertEqual(len(hit["role_conflicts"][0]["stored_targets"]), 2)

    def test_concurrent_uploads_cannot_both_admit_one_situation(self):
        start = Barrier(2)
        def upload(batch):
            start.wait(timeout=5)
            return self.assess(batch, case(batch, "Identify the only balanced subset."))["decision"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(upload, ["A", "B"]))
        self.assertCountEqual(outcomes, ["PASS", "REJECT"])

    def test_repeated_contract_workflow_needs_substantive_corroboration(self):
        checks = {"claim_contracts": [{"observable": "conditional adjusted portfolio liquidation shortfall",
                                       "estimand": {"estimator": "paired minimum discounted loan collateral reserve"},
                                       "transforms": [{"rule": "discount each tranche then sum before applying cap"}]}]}
        def scoped(cid, request):
            row, data = case(cid, request)
            path = f"cases/{cid}/checks.json"
            row["checks_path"] = path
            data[path] = json.dumps(checks).encode()
            return row, data
        self.assess("A", scoped("A", "Estimate the adjusted portfolio liquidation shortfall under revised monthly caps."))
        overlap = self.assess("B", scoped("B", "For the adjusted portfolio liquidation shortfall, give the risk desk's numerical answer."))
        self.assertEqual(overlap["decision"], "REVIEW")
        self.assertIn("estimators", overlap["near_duplicates"][0]["matches"][0]["reason"])
        distinct = self.assess("C", scoped("C", "Name the officer who may sign the museum lease."))
        self.assertEqual(distinct["decision"], "PASS")

    def test_coverage_failure_rolls_back_index_and_roles(self):
        first = case("A", "Find approved disbursements.")
        second = case("B", "Determine the legislative signature quorum.")
        self.assess("A", first)
        with patch("diversity.record_cases", side_effect=RuntimeError("test coverage failure")):
            with self.assertRaises(RuntimeError):
                self.assess("B", second, roles=[(sha("input"), sha("wrong"))])
        retry = self.assess("B", second, roles=[(sha("input"), sha("right"))])
        self.assertTrue(retry["committed"])
        self.assertEqual(retry["metrics"]["before"]["archives"], 1)

    def test_invalid_projection_never_partly_commits(self):
        a = case("A.1", "Original.")
        b = case("A.2", "Different.", "signed bank balance")
        bad = copy.deepcopy(b)
        bad[0]["exhibits"][0]["sha256"] = sha("forged")
        with self.assertRaises(ValueError):
            self.assess("A", a, bad)
        self.assertFalse(self.path.exists())
        with self.assertRaises(ValueError):
            self.assess("A", a, a)
        with self.assertRaises(ValueError):
            self.assess("A", a, roles=[("x", sha("target"))])


if __name__ == "__main__":
    unittest.main()
