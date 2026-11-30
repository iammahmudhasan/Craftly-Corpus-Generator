"""Portable static V21 checks on a wholly synthetic, train-only test fixture."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from structure import validate


def dumps(obj):
    return (json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def sha(data):
    return sha256(data).hexdigest()


def fixture():
    """Minimal structural fixture. All witness text is artificial unit-test data."""
    batch = "v21-test"
    cases, rows, records = [], [], {}
    relations = ["primary"] * 3 + ["equivalent_request"] * 2 + [
        "decisive_change", "placebo", "missing_evidence", "mechanism_transfer"]
    for i, rel in enumerate(relations):
        cid = batch + "-c" + str(i)
        rid = cid + "-reply"
        bn = i == 1
        req = ("কোন বাক্সটি লেখা আছে?" if bn else f"Which numbered sample is identified in fixture {i}?")
        reply = "লাল বাক্স।" if bn else f"Sample {i}."
        turns = [{"role": "user", "content": req}, {"role": "assistant", "content": reply}]
        if i == 0:
            for j in range(3):
                turns += [{"role":"user", "content":f"Give fixture annotation {j}."},
                          {"role":"assistant", "content":f"Annotation {j}."}]
        path = f"cases/{cid}/"
        cases.append(dict(id=cid, partition="train", track="office", language="bn" if bn else "en",
                          domain="unit test", difficulty=["hard","easy","moderate"][i%3],
                          family="test", parent_case_id=None if rel=="primary" else cases[0]["id"],
                          variant_relation=rel, workplace={k:"Test fixture" for k in
                              ("requester_role","trigger","needed_deliverable","next_use")},
                          messages=turns,exhibits=[],ledger_path=path+"ledger.json",
                          checks_path=path+"checks.json",status="RELEASE"))
        obs = [{"obl_id":"O1","kind":"explanation","slot":"sample","clause":req,
                "template_covered":False,"state":"delivered","delivered_ref":"assistant","witness":"fixture"}]
        ledger = {k:[] for k in ("atoms","facts","claims","atom_dispositions","fact_dispositions",
                                  "tensions","hypotheses","dependencies","sensitivity")}
        ledger.update(schema="craftly.r10.ledger.v1",obligations=obs,gate="RELEASE")
        checks = dict(case_id=cid, projection_notes={"DEMAND":"Only CHAT is projected in this synthetic fixture."})
        records[path+"checks.json"] = checks
        records[path+"ledger.json"] = ledger
        rows.append(dict(id=rid,case_id=cid,partition="train",operation="CHAT",profile="r10.chat.v1_2k",
                         language=cases[-1]["language"], family="test",
                         input={"operation":"CHAT","messages":turns[:1],"verified_state":{},
                                "tool_context":{"allowed_tools":[],"required":False}},target=reply,evidence_ids=[]))
    anchor = cases[0]
    records[anchor["ledger_path"].replace("ledger.json","augmentation.json")] = [
        dict(case_id=c["id"],parent_case_id=anchor["id"],variant_relation=c["variant_relation"])
        for c in cases[3:]]
    receipts, gates = {}, {}
    for i in range(1,7):
        gate="G"+str(i)
        receipts[gate] = dict(observed="Synthetic fixture result",negative_control_witness="Synthetic test control",
                              row_ids=[r["id"] for r in rows])
        gates[gate] = dict(status="pass", evidence=[anchor["checks_path"]])
    records[anchor["checks_path"]]["gate_receipts"] = receipts
    records.update({"CASES.jsonl":cases,"ROLE-CANDIDATES.jsonl":rows,
                    "coverage.json":{"authoring_revision":"r11.2-v21","reference_complete":True,
                                     "authoring_brief":{"batch_id":batch,"track":"office"},"gates":gates},
                    "MANIFEST.json":{"schema":"craftly.external-corpus.intake.v2","contract":"r10-v1",
                                     "prompt_version":"r11.2-v21","partition":"train","track":"office",
                                     "batch_id":batch,"rights":{"status":"pending_craftly_review"},
                                     "generator":{"model":"fixture","provider":"fixture","interface":"offline",
                                                  "generated_at_utc":"2026-11-01T00:00:00Z"}}})
    return records


def encode(records):
    members = {}
    for key,value in records.items():
        if key == "MANIFEST.json":
            continue
        if key.endswith(".jsonl"):
            members[key] = b"".join(dumps(r) for r in value)
        elif key.endswith(".json"):
            members[key] = dumps(value)
        else:
            members[key] = value
    m = deepcopy(records["MANIFEST.json"])
    roles, cases = records["ROLE-CANDIDATES.jsonl"], records["CASES.jsonl"]
    m["counts"] = {"cases":len(cases), **{k:sum(c["language"]==k for c in cases) for k in ("bn","en")},
                   **{k.lower():sum(r["operation"]==k for r in roles)
                      for k in ("CHAT","DEMAND","EXTRACT","TRACE","SYNTH")}}
    m["files"] = [dict(path=k,bytes=len(v),sha256=sha(v)) for k,v in members.items()]
    return {**members,"MANIFEST.json":dumps(m)}


class StructureTests(unittest.TestCase):
    def test_complete_fixture(self):
        self.assertEqual(validate(encode(fixture())), [])

    def test_missing_checks_or_exhibit_bytes(self):
        f = fixture()
        c = f["CASES.jsonl"][0]
        del f[c["checks_path"]]
        self.assertIn("missing case-local",str(validate(encode(f))))
        f = fixture()
        c = f["CASES.jsonl"][0]
        key = "cases/"+c["id"]+"/exhibits/fixture.txt"
        f[key] = b"Sample 0.\n"
        c["exhibits"].append(dict(id="E1",path=key,title="Sample notice",kind="notice",
                                  first_visible_turn=1,authority="fictional",sha256=sha(f[key])))
        self.assertIn("unaccounted exhibit bytes",str(validate(encode(f))))

    def test_escaped_bom_and_edited_projection(self):
        f = fixture()
        row = f["ROLE-CANDIDATES.jsonl"][0]
        row["target"] = "changed"
        self.assertIn("CHAT completion",str(validate(encode(f))))
        row["target"] += "\ufeff"
        f["CASES.jsonl"][0]["messages"][1]["content"] = row["target"]
        self.assertIn("embedded BOM",str(validate(encode(f))))

    def test_missing_or_mismatched_provenance(self):
        f = fixture()
        f["coverage.json"]["authoring_brief"]["batch_id"] = "wrong"
        self.assertIn("authoring brief",str(validate(encode(f))))
        f = fixture()
        f["CASES.jsonl"][2]["status"] = "HOLD"
        self.assertIn("ledger gate",str(validate(encode(f))))

    def test_evidence_and_gate_fail_closed(self):
        f = fixture()
        f["coverage.json"]["gates"]["G4"]["status"] = "pending"
        self.assertIn("G4=pending",str(validate(encode(f))))
        f = fixture()
        f["ROLE-CANDIDATES.jsonl"][0]["evidence_ids"] = ["foreign"]
        self.assertTrue(validate(encode(f)))

    def test_strict_data_and_size(self):
        m = encode(fixture())
        self.assertTrue(validate({**m,"coverage.json":b'{"k":0,"k":1}'}))
        self.assertTrue(validate({**m,"coverage.json":b'{"k":1e900}'}))
        self.assertTrue(validate({**m,"CASES.jsonl":m["CASES.jsonl"]+b"\n"}))
        self.assertTrue(validate({**m,"CASES.jsonl":b'['*2000+b']'*2000}))
        self.assertTrue(validate({**m,"MANIFEST.json":b" "*(8*1024*1024+1)}))
        self.assertTrue(validate({**m,"coverage.json":b"{}"}))
        self.assertTrue(validate({**m,"evil.py":b"bad"}))

    def test_presentation_runs_importer_content_checks(self):
        f = fixture()
        c = f["CASES.jsonl"][1]
        row = f["ROLE-CANDIDATES.jsonl"][1]
        payload = row["input"]
        del payload["tool_context"]
        payload.update(mode="present", audience="reviewer", format="craftly.alphabet.presentation.reference.v1")
        header = dict(schema=payload["format"], language=c["language"], audience="reviewer",
                      purpose="fixture",result_state="RELEASE",fallback="answer")
        block = dict(id="sample",type="paragraph",obligation_ids=["O1"],content={"text":"লাল বাক্স।"})
        row["target"] = json.dumps([header,block],ensure_ascii=False)
        self.assertEqual(validate(encode(f)), [])
        block["content"] = {}
        row["target"] = json.dumps([header,block],ensure_ascii=False)
        self.assertIn("typed content",str(validate(encode(f))))
        block["content"] = {"text":"লাল বাক্স।"}
        block["obligation_ids"] = []
        row["target"] = json.dumps([header,block],ensure_ascii=False)
        self.assertIn("missing or foreign obligation",str(validate(encode(f))))

    def test_case_content_is_never_executed(self):
        f = fixture()
        c = f["CASES.jsonl"][0]
        path = "cases/" + c["id"] + "/exhibits/inert.txt"
        with tempfile.TemporaryDirectory() as directory:
            marker = Path(directory) / "executed"
            content = ("__import__('pathlib').Path(" + repr(str(marker)) + ").touch()").encode()
            f[path] = content
            c["exhibits"].append(dict(id="E1",path=path,title="Inert text",kind="notice",
                                      first_visible_turn=1,authority="fictional",sha256=sha(content)))
            l = f[c["ledger_path"]]
            a = dict(atom_id="R1.1",packet_id="packet",exhibit_id="E1",seq=1,text=content.decode(),
                     byte_start=0,byte_end=len(content),parser=None,text_sha256=sha(content))
            a.update(dict.fromkeys("issuer signed numbered dated memo subject row_label column_label".split()))
            l["atoms"].append(a)
            l["atom_dispositions"].append(dict(atom_id="R1.1",state="ruled_out",reason="out_of_scope",
                                               witness="fixture",bound_to=None,decided_by="checked rule"))
            self.assertEqual(validate(encode(f)),[])
            self.assertFalse(marker.exists())
            a["text_sha256"] = "0"*64
            self.assertIn("atom text",str(validate(encode(f))))

    def test_synth_is_only_parsed(self):
        f = fixture()
        c = f["CASES.jsonl"][1]
        r = deepcopy(f["ROLE-CANDIDATES.jsonl"][1])
        obs = f[c["ledger_path"]]["obligations"][0]
        prompt = c["messages"][0]["content"]
        r.update(id=c["id"]+"-kernel",operation="SYNTH",profile="r10.synth.v1_2k",
                 input=dict(operation="SYNTH",mode="solve",request=prompt,facts=[],hypotheses=[],
                            obligations=[{k:obs[k] for k in ("kind","slot","clause")}]))
        f["ROLE-CANDIDATES.jsonl"].append(r)
        receipt = f[f["CASES.jsonl"][0]["checks_path"]]["gate_receipts"]["G2"]
        receipt["row_ids"].append(r["id"])
        wire = "BIND x setting 1\nLANG python3\nIMPORTS -\nCODE\n|def solve(inputs):\n| "
        r["target"] = wire+' return {"sample": inputs["x"]}\nEND_CODE'
        self.assertEqual(validate(encode(f)), [])
        with tempfile.TemporaryDirectory() as d:
            marker = Path(d)/"kernel-executed"
            r["target"] = wire+f" open({str(marker)!r}, 'w').write('oops')\nEND_CODE"
            self.assertIn("kernel static policy",str(validate(encode(f))))
            self.assertFalse(marker.exists())


if __name__ == "__main__":
    unittest.main()
