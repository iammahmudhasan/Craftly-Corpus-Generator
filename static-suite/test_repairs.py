"""Tests use fictional cases, no external fixtures or uploaded code execution."""
import json
import unittest

from repairs import CASES, COVERAGE, FORMAT, MANIFEST, ROWS, canonical, repair, sha


def data(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def add_manifest(files, **overrides):
    defaults = dict(schema="craftly.external-corpus.intake.v2", contract="r10-v1",
                    prompt_version="r11.2-v21", partition="train", batch_id="sample",
                    rights={"status": "pending_craftly_review", "agreement_ref": None},
                    counts=dict(cases=1, en=1, bn=0, demand=1, trace=0, synth=0, chat=0, extract=0))
    if MANIFEST in files:
        defaults.update(json.loads(files[MANIFEST]))
    defaults.update(overrides)
    defaults["files"] = [dict(path=k, bytes=len(v), sha256=sha(v)) for k, v in files.items() if k != MANIFEST]
    files[MANIFEST] = data(defaults)
    return files


CASE = "sample-c"
RID = "sample-r"
CHK = f"cases/{CASE}/checks.json"
LED = f"cases/{CASE}/ledger.json"
EX = f"cases/{CASE}/record.txt"


def fixture():
    source = b"Count 13."
    history = [dict(role="user", content="List the fee."), dict(role="assistant", content="Which docket?"),
               dict(role="user", content="For River, list the rate."), dict(role="assistant", content="Here is the rate.")]
    exhibits = [dict(id="E1", path=EX, sha256=sha(source))]
    case = dict(id=CASE, messages=history, checks_path=CHK, ledger_path=LED, exhibits=exhibits, partition="train", language="en")
    atom = dict(atom_id="A1", exhibit_id="E1", byte_start=0, byte_end=len(source), text=source.decode(), text_sha256=sha(source), signed=True)
    ledger = dict(atoms=[atom], obligations=[dict(obl_id="earlier", clause="fee"), dict(obl_id="latest", clause="rate")])
    snap = dict(user_turn=2, history_sha256=sha(canonical(history[:3])), ledger_sha256=sha(data(ledger)),
                visible_obligation_ids=["latest"], inherited_user_turns={"earlier": 1})
    role = dict(id=RID, operation="DEMAND", input=dict(operation="DEMAND", request=history[2]["content"]),
                case_id=CASE, partition="train", language="en", target="ROUTE ledger\nTYPE NONE\nOBL quantity|rate|rate", evidence_ids=["E1"])
    return add_manifest({CASES: data(case) + b"\n", ROWS: data(role) + b"\n", CHK: data(dict(demand_snapshots={RID: snap})),
                         LED: data(ledger), EX: source, COVERAGE: data({"gates": {}})})


def rerow(files, **kwargs):
    row = json.loads(files[ROWS])
    row.update(kwargs)
    files[ROWS] = data(row) + b"\n"
    return add_manifest(files)


def deck():
    head = dict(schema=FORMAT, language="en", audience="Clerk", purpose="report", result_state="RELEASE", fallback="answer")
    block = dict(id="result", type="paragraph", obligation_ids=["rate"], content={"text": "Thirteen."})
    return [head, block]


class RepairTests(unittest.TestCase):
    def test_real_snapshot_defect_and_idempotence(self):
        raw = fixture()
        expected = json.loads(raw[ROWS])
        expected["evidence_ids"] = []
        repaired, events, holds = repair(raw)
        self.assertEqual(holds, [])
        self.assertEqual(json.loads(repaired[ROWS]), expected)
        self.assertEqual([e["code"] for e in events], ["demand_snapshot_evidence", "manifest_reseal"])
        self.assertEqual(events[0]["before_sha256"], sha(raw[ROWS].rstrip(b"\n")))
        self.assertEqual(events[0]["after_sha256"], sha(repaired[ROWS].rstrip(b"\n")))
        for key in set(raw) - {ROWS, MANIFEST}:
            self.assertEqual(raw[key], repaired[key])
        manifest = json.loads(repaired[MANIFEST])
        self.assertEqual(manifest["rights"], json.loads(raw[MANIFEST])["rights"])
        for entry in manifest["files"]:
            self.assertEqual(entry["sha256"], sha(repaired[entry["path"]]))
        self.assertEqual(repair(repaired), (repaired, [], []))

    def test_mismatched_snapshot_fails_transactionally(self):
        for key, invalid in (("history_sha256", "1" * 64), ("ledger_sha256", "2" * 64),
                             ("visible_obligation_ids", []), ("inherited_user_turns", {"earlier": 2})):
            with self.subTest(key=key):
                files = fixture()
                check = json.loads(files[CHK])
                check["demand_snapshots"][RID][key] = invalid
                files[CHK] = data(check)
                add_manifest(files)
                fixed, events, holds = repair(files)
                self.assertEqual((fixed, events), (files, []))
                self.assertTrue(holds)

    def test_only_snapshot_and_otherwise_exact_evidence(self):
        files = fixture()
        files[CHK] = b'{}'
        add_manifest(files)
        self.assertEqual(repair(files), (files, [], []))

    def test_pinned_member_or_row_is_preserved(self):
        for hash_to_pin in (lambda f: sha(f[ROWS]), lambda f: sha(canonical(json.loads(f[ROWS]))),
                            lambda f: sha(f[ROWS].rstrip(b"\n"))):
            files = fixture()
            files[COVERAGE] = data({"pinned": hash_to_pin(files)})
            add_manifest(files)
            fixed, _, holds = repair(files)
            self.assertEqual(fixed, files)
            self.assertIn("receipt", holds[0])

    def test_source_integrity_and_partitions(self):
        files = fixture()
        files[EX] = b"Count 14."
        self.assertIn("pin disagrees", repair(files)[2][0])
        for name in (CASES, ROWS):
            files = fixture()
            item = json.loads(files[name])
            item["partition"] = "test"
            files[name] = data(item)
            add_manifest(files)
            self.assertIn("outside TRAIN", repair(files)[2][0])
        files = fixture()
        add_manifest(files, signature="opaque")
        self.assertIn("signed", repair(files)[2][0])

    def test_exact_presentation_object_lines_and_arrival_as_array(self):
        for target in (deck(), "\n".join(data(o).decode() for o in deck())):
            files = rerow(fixture(), operation="CHAT", input={"operation": "CHAT", "mode": "present", "format": FORMAT, "audience": "Clerk"},
                          target=target)
            fixed, events, holds = repair(files)
            self.assertEqual(holds, [])
            self.assertEqual(json.loads(json.loads(fixed[ROWS])["target"]), deck())
            self.assertIn("present_array_wire", [e["code"] for e in events])
            self.assertFalse(repair(fixed)[2])

    def test_presentation_target_with_pin_is_held(self):
        target = "\n".join(data(o).decode() for o in deck())
        files = rerow(fixture(), operation="CHAT", input={"operation": "CHAT", "mode": "present", "format": FORMAT, "audience": "Clerk"}, target=target)
        files[CHK] = data({"target_sha256": sha(target.encode())})
        add_manifest(files)
        self.assertIn("pins the original presentation", repair(files)[2][0])

    def test_extract_foreign_evidence_requires_own_atom_byte_proof(self):
        x = dict(operation="EXTRACT", atom_id="A1", text="Count 13.", header={"signed": True})
        files = rerow(fixture(), operation="EXTRACT", input=x, target="Z1 -", evidence_ids=["E1", "GHOST", "E1"])
        fixed, _, holds = repair(files)
        self.assertFalse(holds)
        self.assertEqual(json.loads(fixed[ROWS])["evidence_ids"], ["E1"])
        x["text"] += " "
        files = rerow(files, input=x, evidence_ids=["E1", "GHOST"])
        fixed, _, holds = repair(files)
        self.assertEqual(json.loads(fixed[ROWS])["evidence_ids"], ["E1", "GHOST"])

    def test_transport_recovers_preexisting_pin(self):
        files = fixture()
        rerow(files, evidence_ids=[])
        original = dict(files)
        files[ROWS] = b"\xef\xbb\xbf" + files[ROWS].replace(b"\n", b"\r\n\r\n")
        repaired, events, holds = repair(files)
        self.assertFalse(holds)
        self.assertEqual(repaired, original)
        self.assertEqual([e["code"] for e in events], ["control_whitespace"])

    def test_mismatched_upload_never_rebaselines_source_or_sidecars(self):
        files = fixture()
        files[CHK] += b" "
        self.assertIn("pin disagrees", repair(files)[2][0])
        files = fixture()
        files[ROWS] = files[ROWS].replace(b"River", b"Delta")
        self.assertIn("pin disagrees", repair(files)[2][0])

    def test_numerals_and_status_cues_remain_advisory(self):
        files = rerow(fixture(), operation="CHAT", input={"operation": "CHAT", "messages": [{"role": "user", "content": "Add 7 and 8."}]},
                      evidence_ids=[], target="15")
        fixed, events, holds = repair(files)
        self.assertFalse(holds)
        self.assertTrue(any(e["level"] == "advisory" and e["code"] == "untraced_numeral" for e in events))
        self.assertEqual(fixed[ROWS], files[ROWS])

    def test_never_round_unrelated_numeric_literals(self):
        files = fixture()
        files[ROWS] = files[ROWS].replace(b'"evidence_ids":', b'"extra_precision":-123.456789012345678987654321, "evidence_ids":')
        add_manifest(files)
        fixed, _, holds = repair(files)
        self.assertFalse(holds)
        self.assertIn(b'"extra_precision":-123.456789012345678987654321', fixed[ROWS])
        self.assertEqual(files[ROWS].replace(b'"evidence_ids":["E1"]', b'"evidence_ids":[]'), fixed[ROWS])

    def test_malformed_json_is_rejected(self):
        for malformed in (b'{"x":1,"x":2}', b'{"x":NaN}', b'{"x":1e999999}', b'{"x":"\\udc00"}'):
            files = fixture()
            files[COVERAGE] = malformed
            add_manifest(files)
            fixed, _, holds = repair(files)
            self.assertEqual(fixed, files)
            self.assertTrue(holds)


if __name__ == "__main__":
    unittest.main()
