"""Release-gate verification tests for worker_service & unified GET/POST workflow."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import tempfile
import unittest

from archive_io import canonical_zip, digest
from test_structure import encode, fixture
from worker_service import REPEAT_AUTHOR_MESSAGE, StorageReconciler


DISTINCT_TOPICS = (
    "customs tariff rebate cutoff scheduling with disputed warehouse manifests",
    "দরপত্র জামানত ও অনুমোদন যাচাই",
    "treasury cash flow liquidity sweep across municipal escrow subaccounts",
    "vendor invoice equivalence check using net withholding credit ledger",
    "payroll overtime exemption cutoff threshold for seasonal harbour crew",
    "procurement bid security voidance when surety letter lacks countersignature",
    "placebo holiday accrual adjustment excluding nonworking port closure days",
    "missing customs broker clearance affidavit for bonded cold storage transit",
    "statistical confidence interval audit for quarterly freight demurrage variance",
)


def make_v21_zip(
    batch_id: str,
    *,
    prompt_prefix: str = "Verify customs duty cutoff reconciliation",
    family: str = "tax_cutoff",
    domain: str = "public_finance",
    bn_extra: str = "ব্যাংক গ্যারান্টি অনুমোদন ও পুনর্মিলন যাচাই",
) -> bytes:
    """Build a valid V21 archive (<20 KB) based on test_structure.fixture() & encode()."""
    base = json.loads(json.dumps(fixture()).replace("v21-test", batch_id))

    for idx, c in enumerate(base["CASES.jsonl"]):
        c["family"] = f"{family}_{idx}" if idx in (0, 2) else family
        c["domain"] = domain
        topic = DISTINCT_TOPICS[idx]
        c["workplace"] = {
            "requester_role": f"auditor_{idx}",
            "trigger": f"{prompt_prefix} {topic}",
            "needed_deliverable": f"Signed memo for {topic}",
            "next_use": f"Archive filing {batch_id}-{idx}",
        }
        if c["language"] == "bn":
            c["messages"][0]["content"] = f"{bn_extra} সংক্রান্ত {topic} নির্ণয় করুন?"
        else:
            c["messages"][0]["content"] = f"{prompt_prefix} on {topic} step {idx}?"
            for turn_idx in range(2, len(c["messages"]), 2):
                c["messages"][turn_idx]["content"] = (
                    f"{prompt_prefix} verify {topic} detail {turn_idx}?"
                )

        ledger = base[c["ledger_path"]]
        ledger["obligations"][0]["clause"] = c["messages"][0]["content"]

    case_by_id = {c["id"]: c for c in base["CASES.jsonl"]}
    for r in base["ROLE-CANDIDATES.jsonl"]:
        r["family"] = case_by_id[r["case_id"]]["family"]
        if r["operation"] == "CHAT" and isinstance(r.get("input"), dict) and "messages" in r["input"]:
            r["input"]["messages"][0]["content"] = case_by_id[r["case_id"]]["messages"][0]["content"]

    return canonical_zip(encode(base))


class WorkerServiceReleaseGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.reconciler = StorageReconciler(self.root / "store", max_upload_bytes=204_800)

    def test_release_gate_all_seven_scenarios(self):
        # 1. Baseline initial GET (empty index, ready)
        st0, get0 = self.reconciler.get_plan()
        self.assertEqual(st0, 200)
        self.assertEqual(get0["index_status"], "ready")
        self.assertEqual(get0["coverage"]["distinct_primary_cases"], 0)

        # Scenario 1: Two simultaneous copies under different batch_ids -> strictly 1 admits, 1 repeats
        zip_a = make_v21_zip(
            "batch-sim-a",
            prompt_prefix="Verify customs duty cutoff reconciliation order",
            bn_extra="শুল্ক পুনর্মিলন আদেশ যাচাই",
        )
        zip_b = make_v21_zip(
            "batch-sim-b",
            prompt_prefix="Verify customs duty cutoff reconciliation order",
            bn_extra="শুল্ক পুনর্মিলন আদেশ যাচাই",
        )
        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(self.reconciler.post_zip, zip_a, original_filename="sim_a.zip")
            f2 = pool.submit(self.reconciler.post_zip, zip_b, original_filename="sim_b.zip")
            r1, r2 = f1.result(), f2.result()

        statuses = sorted([r1[0], r2[0]])
        self.assertEqual(statuses, [201, 409])
        rejected = r1[1] if r1[0] == 409 else r2[1]
        self.assertEqual(rejected["code"], "repeated_workflow")
        self.assertEqual(rejected["message"], REPEAT_AUTHOR_MESSAGE)
        self.assertTrue(len(rejected["affected_cases"]) >= 1)

        _, get1 = self.reconciler.get_plan()
        # fixture() contains 3 primary cases + 6 linked variants (including 1 Bangla primary!)
        self.assertEqual(get1["coverage"]["distinct_primary_cases"], 3)
        self.assertEqual(get1["coverage"]["linked_variants"], 6)
        self.assertEqual(get1["coverage"]["by_language"].get("bn"), 1)

        # Scenario 2: Interrupted publish + retry (stays out of GET until committed; retry succeeds; 2nd retry is idempotent)
        zip_int = make_v21_zip(
            "batch-int-1",
            prompt_prefix="Audit multi-warehouse inventory transfer variance",
            family="inventory_variance",
            bn_extra="গুদাম হিসাব পুনর্মিলন যাচাই",
        )
        with self.assertRaises(RuntimeError):
            self.reconciler.post_zip(zip_int, original_filename="int_1.zip", simulate_interrupt_after_stage=True)

        _, get_during_int = self.reconciler.get_plan()
        self.assertEqual(get_during_int["coverage"]["distinct_primary_cases"], 3)

        st_retry, res_retry = self.reconciler.post_zip(zip_int, original_filename="int_1.zip")
        self.assertEqual(st_retry, 201)
        self.assertEqual(res_retry["corpus_seq"], 2)

        # Idempotent retry of already-committed batch returns existing receipt with no new sequence
        st_idem, res_idem = self.reconciler.post_zip(zip_int, original_filename="int_1.zip")
        self.assertEqual(st_idem, 200)
        self.assertTrue(res_idem.get("idempotent"))
        self.assertEqual(res_idem["corpus_seq"], 2)

        # Scenario 3 & 4 & 5: Genuinely different workflow in same domain + new Bangla keyword + linked variants
        zip_diff = make_v21_zip(
            "batch-diff-1",
            prompt_prefix="Determine procurement tender disqualification when bid bond expired",
            family="procurement_bid_validity",
            domain="public_finance",
            bn_extra="দরপত্র জমা দেওয়ার পর অনুমোদন ও ব্যাংক গ্যারান্টি পুনর্মিলন",
        )
        st_diff, res_diff = self.reconciler.post_zip(zip_diff, original_filename="diff_1.zip")
        self.assertEqual(st_diff, 201)
        self.assertEqual(res_diff["corpus_seq"], 3)
        self.assertEqual(res_diff["coverage"]["distinct_primary_cases"], 9)
        self.assertEqual(res_diff["coverage"]["linked_variants"], 18)
        self.assertEqual(res_diff["coverage"]["by_language"].get("bn"), 3)
        self.assertGreaterEqual(res_diff["coverage"]["keyword_root_counts"].get("authorization", 0), 1)

        # Scenario 6: Malformed input & >200 KB rejection -> rejected cleanly without changing GET
        st_mal, res_mal = self.reconciler.post_zip(b"not-a-zip", original_filename="bad.zip")
        self.assertEqual(st_mal, 422)
        self.assertEqual(res_mal["code"], "invalid_archive")

        st_big, res_big = self.reconciler.post_zip(b"x" * 204_801, original_filename="huge.zip")
        self.assertEqual(st_big, 413)
        _, get_after_bad = self.reconciler.get_plan()
        self.assertEqual(get_after_bad["coverage"]["distinct_primary_cases"], 9)

        # Scenario 7: Storage addition & removal reconciliation -> flags stale/withholds publication until reconciled
        zip_ext = make_v21_zip(
            "batch-ext-1",
            prompt_prefix="Inspect statistical uncertainty interval around seasonal port backlog",
            family="customs_uncertainty",
            bn_extra="পরিসংখ্যানগত অনিশ্চয়তা যাচাই",
        )
        eval_zip = make_v21_zip(
            "batch-eval-secret",
            prompt_prefix="Private eval benchmark problem",
            bn_extra="গোপন মূল্যায়ন প্রশ্ন",
        )
        eval_digest = digest(eval_zip)

        catalog = self.reconciler._load_published()
        expected_map = {it["batch_id"]: it["source_sha256"] for it in catalog["items"]}
        expected_map["batch-ext-1"] = digest(zip_ext)

        stale_state = self.reconciler.audit_against_storage(expected_map)
        self.assertEqual(stale_state["index_status"], "stale")

        st_withheld, res_withheld = self.reconciler.get_plan()
        self.assertEqual(st_withheld, 503)
        self.assertTrue(res_withheld["publication_withheld"])
        self.assertEqual(res_withheld["coverage"]["suggested_gaps"], [])

        all_storage_items = [
            {"batch_id": "batch-ext-1", "bytes": zip_ext, "sha256": digest(zip_ext), "original_filename": "ext_1.zip"},
            {"batch_id": "batch-eval-secret", "bytes": eval_zip, "sha256": eval_digest, "original_filename": "eval.zip"},
        ]
        for it in catalog["items"]:
            raw_bytes = (self.root / "store" / "originals" / f"{it['source_sha256']}.zip").read_bytes()
            all_storage_items.append(
                {
                    "batch_id": it["batch_id"],
                    "bytes": raw_bytes,
                    "sha256": it["source_sha256"],
                    "original_filename": it["original_filename"],
                    "corpus_seq": it["corpus_seq"],
                }
            )

        pages = [
            {"archives": all_storage_items[:3], "next_cursor": "p2"},
            {"archives": all_storage_items[3:], "next_cursor": None},
        ]

        def fetch_page(cursor):
            return pages[0] if cursor is None else pages[1]

        rec_state = self.reconciler.reconcile_from_object_storage(fetch_page, eval_digests={eval_digest})
        self.assertEqual(rec_state["index_status"], "ready")
        st_ready, get_ready = self.reconciler.get_plan()
        self.assertEqual(st_ready, 200)
        self.assertEqual(get_ready["coverage"]["distinct_primary_cases"], 12)


if __name__ == "__main__":
    unittest.main()
