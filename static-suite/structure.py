"""Offline V21 TRAIN structural validation of repaired member bytes.

The V21 author's checker handles the closed wire, complete gate declarations,
references, and source hashes. Additional checks below cover factual column
presence and visible provenance from §4.3 and §8.2, and reuse the importer's
static presentation checker. A pass never certifies external custody, rights,
independent review, model-native replay, or correctness of a source or kernel.
"""
from __future__ import annotations

from json import loads
import re

import present_v21
from v21_wire import check_members

ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}")
FACT_FIELDS = set("fact_id atom_id attribute pointer value_norm unit status replaced_span qualifier_span origin receipt_key".split())
DISPOSITION_FIELDS = set("state reason witness bound_to decided_by".split())
OBLIGATION_FIELDS = set("obl_id kind slot clause template_covered state delivered_ref witness".split())
HYPOTHESIS_FIELDS = set("hyp_id parent_hyp_id statement formal_expr premises_json falsifier_spec status receipt_sha256".split())
RULED_OUT = {"replaced", "not_in_force", "lacks_authority", "duplicate", "out_of_scope", "touches_no_claim"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def text(value):
    return isinstance(value, str) and bool(value.strip())


def verify_ledger(ledger, name):
    def check(condition, message):
        require(condition, name + ": " + message)

    check("dependencies" in ledger and "sensitivity" in ledger, "missing dependencies or sensitivity")
    atoms = {a["atom_id"]: a for a in ledger["atoms"]}
    for atom in atoms.values():
        check(text(atom.get("packet_id")) and type(atom.get("seq")) is int and atom["seq"] >= 1
              and "parser" in atom, "missing packet, sequence, or parser declaration")
    for fact in ledger["facts"]:
        check(FACT_FIELDS <= fact.keys(), "missing fact columns")
        check(fact["status"] in {"in_force", "pending", "requested", "void"}, "unknown fact status")
        if fact["origin"] == "extract_v1":
            line = atoms[fact["atom_id"]]["text"]
            for key in ("pointer", "replaced_span", "qualifier_span"):
                span = fact[key]
                if span is None and key != "pointer":
                    continue
                check(text(span) and len(span) <= 64 and line.find(span) >= 0
                      and line.find(span) == line.rfind(span), "unresolved neural fact span")
    for claim in ledger["claims"]:
        check({"slot", "value", "display", "source"} <= claim.keys()
              and claim["source"] in ("template", "composition"), "missing claim columns or unknown source")
        if claim["source"] == "template":
            check(text(claim.get("template_id")), "template claim lacks template ID")
    for field in ("atom_dispositions", "fact_dispositions"):
        for disposition in ledger[field]:
            check(DISPOSITION_FIELDS <= disposition.keys(), "missing disposition columns")
            if disposition["state"] == "ruled_out":
                check(disposition["reason"] in RULED_OUT, "unknown ruled-out reason")
    for tension in ledger["tensions"]:
        check({"tension_id", "resolution", "history"} <= tension.keys()
              and tension.get("state") in {"open", "resolved"} and tension.get("type") in
              {"rival", "orphan", "back_reference", "dangling", "qualifier", "misread", "unsupported"},
              "invalid tension columns or state")
    for obligation in ledger["obligations"]:
        check(OBLIGATION_FIELDS <= obligation.keys()
              and obligation["state"] in {"open", "delivered", "out_of_scope", "held"}, "invalid obligation")
        if obligation["state"] in {"held", "out_of_scope"}:
            check(bool(obligation["witness"]), "held/out-of-scope obligation lacks witness")
        if obligation["state"] == "delivered":
            check(bool(obligation["delivered_ref"]), "delivered obligation lacks reference")
    for hypothesis in ledger["hypotheses"]:
        check(HYPOTHESIS_FIELDS <= hypothesis.keys() and hypothesis["status"] in
              {"proposed", "tested", "refuted", "supported_within_scope", "formally_proven", "unresolved"},
              "invalid hypothesis columns or state")


def verify_provenance(parsed):
    manifest = parsed["MANIFEST.json"]
    batch_id = manifest["batch_id"]
    generator = manifest["generator"]
    require(all(text(generator.get(k)) for k in ("provider", "model", "interface")), "missing generator identity fields")
    brief = parsed["coverage.json"].get("authoring_brief")
    require(isinstance(brief, dict) and brief.get("batch_id") == batch_id
            and brief.get("track") == manifest["track"], "authoring brief batch or track mismatch")
    cases = {c["id"]: c for c in parsed["CASES.jsonl"]}
    rows = parsed["ROLE-CANDIDATES.jsonl"]
    row_ids = {r["id"] for r in rows}
    require(row_ids.isdisjoint(cases), "case and role row identifiers collide")
    require(all(i.startswith(batch_id) and i != batch_id for i in (*cases, *row_ids)),
            "case or row identifier lacks batch prefix")
    for cid, case in cases.items():
        work = case["workplace"]
        require(isinstance(work, dict) and all(text(work.get(k)) for k in
                ("requester_role", "trigger", "needed_deliverable", "next_use")), cid + ": incomplete workplace")
        nturns = sum(m["role"] == "user" for m in case["messages"])
        for source in case["exhibits"]:
            require(ID.fullmatch(source["id"]) and text(source.get("kind")) and text(source.get("title"))
                    and "authority" in source and type(source.get("first_visible_turn")) is int
                    and 1 <= source["first_visible_turn"] <= nturns, cid + ": invalid exhibit metadata")
        require(case["ledger_path"] is not None, cid + ": V21 §8.2 requires a case-local ledger")
        ledger = parsed[case["ledger_path"]]
        require(ledger["gate"] == case["status"], cid + ": case status disagrees with ledger gate")
        verify_ledger(ledger, case["ledger_path"])
        checks = parsed[case["checks_path"]]
        if "case_id" in checks:
            require(checks["case_id"] == cid, cid + ": foreign checks case_id")
        for handle in checks.get("synth_prefixes", {}).values():
            verify_ledger(parsed[handle["ledger_path"]], handle["ledger_path"])
    for row in rows:
        rid = row["id"]
        require("\ufeff" not in row["target"], rid + ": embedded BOM in target")
        x = row["input"]
        case = cases[row["case_id"]]
        if row["operation"] == "CHAT" and "messages" in x:
            turn = sum(m["role"] == "user" for m in x["messages"])
            visible = {e["id"] for e in case["exhibits"] if e["first_visible_turn"] <= turn}
            require(set(row["evidence_ids"]) <= visible, rid + ": CHAT cites a future exhibit")
        if row["operation"] == "CHAT" and x.get("mode") == "present":
            # The reference checker already strictly parsed this exact target.
            final = len(x["messages"]) + 1 == len(case["messages"])
            ledger = parsed[case["ledger_path"]]
            obligations = ledger["obligations"] if final else None
            present_v21.validate(x, row["target"], loads, language=row["language"], obligations=obligations)
            if final:
                require(loads(row["target"])[0]["result_state"] == ledger["gate"],
                        rid + ": presentation gate disagrees with final ledger")


def validate(members: dict[str, bytes]) -> list[str]:
    """Return an empty list on structural pass, otherwise the first blocking defect."""
    try:
        parsed = check_members(members)
        verify_provenance(parsed)
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, SyntaxError, ArithmeticError,
            RecursionError, MemoryError) as exc:
        detail = str(exc).replace("\n", " ").replace("\r", " ")[:500]
        return [f"V21 structure ({type(exc).__name__}): {detail}"]
    return []
