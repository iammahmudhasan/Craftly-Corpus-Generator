"""r12_case_prune removes only failing cases and keeps the archive consistent; provenance survives."""

import hashlib
import io
import json
import unittest
import zipfile

from r12_case_prune import drop_case, prune_archive


def _archive(case_ids, variants=None):
    variants = variants or {}
    cases = [{"case_id": c, "variant_of": variants.get(c)} for c in case_ids]
    files = {f"exhibits/{c}/e1.txt": f"text {c}".encode() for c in case_ids}
    cb = ("\n".join(json.dumps(c) for c in cases) + "\n").encode()
    sha = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()} | {"cases.jsonl": hashlib.sha256(cb).hexdigest()}
    man = {"format_version": "r12.1-zip/1", "case_count": len(cases), "sha256": sha}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps(man))
        zf.writestr("cases.jsonl", cb)
        for k, v in files.items():
            zf.writestr(k, v)
    return buf.getvalue()


def _read(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        man = json.loads(zf.read("manifest.json"))
        ids = [json.loads(l)["case_id"] for l in zf.read("cases.jsonl").splitlines() if l.strip()]
        names = set(zf.namelist())
        cb = zf.read("cases.jsonl")
    return man, ids, names, cb


class CasePruneTests(unittest.TestCase):
    def test_drop_removes_case_variants_and_files(self):
        man, ids, names, cb = _read(drop_case(_archive(["a", "b", "c"], {"c": "b"}), "b"))
        self.assertEqual(ids, ["a"])
        self.assertEqual(man["case_count"], 1)
        self.assertEqual(man["pruned_cases"], ["b", "c"])
        self.assertNotIn("exhibits/b/e1.txt", names)
        self.assertEqual(set(man["sha256"]), {"cases.jsonl", "exhibits/a/e1.txt"})
        self.assertEqual(man["sha256"]["cases.jsonl"], hashlib.sha256(cb).hexdigest())

    def test_prune_until_valid_and_reject_batch_defects(self):
        def fake_validate(raw):
            _, ids, _, _ = _read(raw)
            return [f"Case {i}: bad" for i in ids if i.startswith("x")]
        res = prune_archive(_archive(["a", "x1", "x2"]), validate=fake_validate)
        self.assertEqual((res["status"], res["dropped"]), ("pruned", ["x1", "x2"]))
        self.assertEqual(prune_archive(_archive(["a"]), validate=fake_validate)["status"], "valid")
        over = prune_archive(_archive(["x1", "x2", "a"]), validate=fake_validate, max_drops=1)
        self.assertEqual(over["status"], "rejected")
        batch = prune_archive(_archive(["a"]), validate=lambda raw: ["Batch must include a presentation"])
        self.assertEqual((batch["status"], batch["dropped"]), ("rejected", []))


if __name__ == "__main__":
    unittest.main()


class ProvenanceTests(unittest.TestCase):
    def test_chain_points_at_first_original(self):
        import tempfile
        from pathlib import Path

        from r12_provenance import load_provenance, source_sha, write_provenance

        with tempfile.TemporaryDirectory() as tmp:
            a, b, c = (Path(tmp) / x for x in "abc")
            for d in (a, b, c):
                d.mkdir()
            write_provenance(a, b, {"z.zip": b"original"})
            write_provenance(b, c, {"z.zip": b"backfilled"})
            want = hashlib.sha256(b"original").hexdigest()
            self.assertEqual(load_provenance(c), {"z.zip": want})
            self.assertEqual(source_sha(c, "z.zip", b"pruned"), want)
            self.assertEqual(source_sha(a, "y.zip", b"raw"), hashlib.sha256(b"raw").hexdigest())


class BackfillVariantFamilyTests(unittest.TestCase):
    def test_variant_gets_parent_family(self):
        from r12_legacy_backfill import backfill_r12_archive_bytes

        cases = [{"case_id": "p1", "task": "abstain", "messages": []}, {"case_id": "v1", "variant_of": "p1", "task": "abstain", "messages": []}]
        cb = ("\n".join(json.dumps(c) for c in cases) + "\n").encode()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("manifest.json", json.dumps({"format_version": "r12.1-zip/1", "batch_id": "b1", "sha256": {}}))
            zf.writestr("cases.jsonl", cb)
        res = backfill_r12_archive_bytes(buf.getvalue(), verify_python=False)
        with zipfile.ZipFile(io.BytesIO(res["upgraded_bytes"])) as zf:
            fams = [json.loads(l)["family_id"] for l in zf.read("cases.jsonl").splitlines() if l.strip()]
        self.assertEqual(fams[0], fams[1])
