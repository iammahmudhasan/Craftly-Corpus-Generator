import hashlib
from pathlib import Path
import tempfile
import unittest

from corpus_coverage import snapshot
from diversity import assess_archive


def docs(batch,question,language="en"):
    root=dict(id=batch+"-c",parent_case_id=None,variant_relation="primary",track="office",
              difficulty="complex",language=language,family="authority_reconciliation",domain="Banking",
              messages=[{"role":"user","content":question}],exhibits=[],workplace={})
    return [root,dict(root,id=batch+"-v",parent_case_id=root["id"],variant_relation="placebo",
                      messages=[{"role":"user","content":question+" Please use the signed memo."}])]


class CoverageTests(unittest.TestCase):
    def test_deltas_on_root_commit_and_replay(self):
        goals=[{"id":"audit","where":{"track":"office","keyword":"authorization"},"min_roots":2}]
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/"diversity.sqlite"
            def invoke(b,case,mode):
                return assess_archive(p,archive_sha256=hashlib.sha256(b.encode()).hexdigest(),
                                      batch_id=b,cases=case,members={},mode=mode)
            self.assertEqual(snapshot(p,targets=goals)["suggested_gaps"][0]["additional_roots"],2)
            row=docs("one","Which authority signed the reconciliation memo?")
            self.assertTrue(invoke("one",row,"admit")["committed"])
            s=snapshot(p,targets=goals)
            self.assertEqual((s["archives"],s["linked_variants"],s["distinct_primary_cases"]),(1,1,1))
            self.assertEqual(s["keyword_root_counts"]["authorization"],1)
            self.assertEqual(s["suggested_gaps"][0]["additional_roots"],1)
            self.assertTrue(invoke("one",row,"admit")["idempotent"])
            self.assertEqual(snapshot(p,targets=goals),s)
            clone=docs("two",row[0]["messages"][0]["content"])
            self.assertEqual(invoke("two",clone,"admit")["decision"],"REJECT")
            self.assertEqual(snapshot(p,targets=goals),s)
            self.assertTrue(invoke("two",clone,"baseline")["committed"])
            self.assertEqual(snapshot(p,targets=goals)["distinct_primary_cases"],1)

    def test_bangla_and_targets(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/"db"
            assess_archive(p,archive_sha256="e"*64,batch_id="three",
                           cases=docs("three","এই কাজের অনুমোদন কার এবং সময়সীমা কত?","bn"),members={},mode="admit")
            s=snapshot(p,targets=[dict(id="bank",where={"language":"bn","keyword":"authorization"},min_roots=1)])
            self.assertEqual(s["suggested_gaps"],[])
            self.assertEqual(s["keyword_root_counts"]["deadline"],1)
            with self.assertRaises(ValueError):
                snapshot(p,targets=[dict(id="bad",where={"unknown":1},min_roots=0)])
