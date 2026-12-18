"""Deterministic verifier-safe backfill helper for older r12.1-zip/1 corpus archives."""
from __future__ import annotations
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import zipfile

from r12_attribution import sanitize_r12_attribution_bytes
from r12_grounding import (
    PLACEHOLDER_RIGHTS_RE,
    PLACEHOLDER_TOOL_NAME_RE,
    UNREVIEWED_LEGACY_VERDICT,
    make_calc_receipt,
    populate_offsets_and_grounding,
    run_python_code_sandbox,
)
from r12_provenance import write_provenance
from r12_traceback import same_traceback_output

# Honest markers for metadata an old archive never recorded (the upload sanitizer erased tool names).
UNRECORDED_TOOL_NAME = "unrecorded-legacy-tool"
LEGACY_MIX_TAG = "legacy_untagged"


def _honest_tools(tools: object) -> tuple[list, bool]:
    """Swap placeholder tool names for the unrecorded marker; True when anything changed."""
    if not isinstance(tools, list): return tools, False
    out: list = []
    changed = False
    for t in tools:
        name = t.strip() if isinstance(t, str) else str((t or {}).get("name") or "").strip() if isinstance(t, dict) else ""
        if PLACEHOLDER_TOOL_NAME_RE.match(name):
            changed = True
            entry = {"name": UNRECORDED_TOOL_NAME, "purpose": "drafting"}
            if entry not in out:
                out.append(entry)
        else:
            out.append(t)
    return out, changed


def _live_matches_record(live: dict, recorded: str) -> bool:
    """A recorded tool output agrees with a fresh run: same stdout, or the same traceback."""
    rec = recorded.strip()
    if live["exit_code"] == 0:
        return not rec or live["stdout"].strip() == rec
    combined = str(live.get("combined") or live["stdout"])
    return bool(rec) and (rec == combined.strip() or rec in combined or same_traceback_output(recorded, combined))

TASK_DEFAULT_SKILL: dict[str, str] = {
    "research.web": "research",
    "documents.read": "report",
    "documents.create": "report",
    "tools.chain": "tools_chain",
    "code.write": "coding_assist",
    "code.debug": "coding_assist",
    "reasoning.math": "math_python",
    "output.structured": "structured_output",
    "conversation.multiturn": "multiturn",
    "discovery.search": "discovery",
    "safety.injection": "safety_injection",
    "abstain": "abstain",
}


def _infer_skill(case: dict) -> str:
    if isinstance(case.get("slides"), list) and len(case["slides"]) >= 3:
        return "presentation"
    msgs = " ".join(str(m.get("content") or "") for m in (case.get("messages") or []) if m.get("role") == "assistant")
    if re.search(r"(?:^|\n)\s*(?:#{1,3}\s*)?(?:Slide|স্লাইড)\s*[-#:]?\s*[\d০-৯]+", msgs, re.I):
        return "presentation"
    if re.search(r"(?:^|\n)\s*(?:#{1,3}\s*)?(?:Step|ধাপ)\s*[-#:]?\s*[\d০-৯]+", msgs, re.I):
        return "explanation"
    return TASK_DEFAULT_SKILL.get(str(case.get("task") or ""), "report")


def _infer_approach(case: dict, skill: str) -> tuple[str, str]:
    task = str(case.get("task") or "")
    used_tools = {
        tc.get("name")
        for m in (case.get("messages") or [])
        if m.get("role") == "assistant"
        for tc in (m.get("tool_calls") or [])
        if isinstance(tc, dict)
    }
    if task == "abstain":
        return "abstain", "Required evidence is missing or unavailable so abstention prevents fabrication."
    if skill == "presentation":
        return "create_presentation", "User deliverable requires ordered slide presentation format."
    if skill == "explanation":
        return "explain_stepwise", "Structured step-by-step walkthrough clarifies findings for the reader."
    if "python.run" in used_tools or "calc" in used_tools:
        return "python.compute", "Exact numerical verification requires executing deterministic Python/calc."
    if used_tools & {"web.search", "web.fetch", "doc.read", "repo.search", "file.read"} or case.get("citations"):
        return "fetch_and_cite", "Response grounds claims directly in retrieved exhibit passages."
    if task == "documents.create":
        return "create_report", "Task produces a standalone structured deliverable from exhibits."
    return "direct_answer", "Concise direct response accurately answers the prompt."


def _backfill_case_grounding(case: dict, exhibit_texts: dict[str, str]) -> list[str]:
    flags: list[str] = []
    populate_offsets_and_grounding(case, exhibit_texts)
    citations = case.get("citations") or []
    noise = case.get("noise") or []

    if not case.get("passages"):
        passages: list[dict] = []
        facts: list[dict] = []
        fact_ids: list[str] = []
        for idx, cit in enumerate(citations, start=1):
            ex_id = str(cit.get("exhibit_id") or "")
            q = str(cit.get("quote") or "")
            txt = exhibit_texts.get(ex_id, "")
            pos = txt.find(q) if (q and txt) else -1
            if pos < 0:
                continue
            pid = f"p{idx}"
            fid = f"f{idx}"
            passages.append({
                "passage_id": pid,
                "exhibit_id": ex_id,
                "char_start": pos,
                "char_end": pos + len(q),
                "quote": q,
            })
            facts.append({
                "fact_id": fid,
                "passage_id": pid,
                "statement": str(cit.get("claim") or q[:120]),
                "status": "in_force",
            })
            fact_ids.append(fid)
        if passages:
            case["passages"] = passages
            case["facts"] = facts
            case["claims"] = [{
                "claim_id": "cl1",
                "statement": facts[0]["statement"],
                "fact_ids": fact_ids,
                "supported": True,
            }]
        else:
            case["passages"] = []
            case["facts"] = []
            case["claims"] = []
            if exhibit_texts:
                flags.append("missing_verifiable_exhibit_quotes")

    if "conflicts" not in case or not isinstance(case["conflicts"], list):
        has_rel_noise = any(isinstance(n, dict) and n.get("relevant") is True for n in noise)
        case["conflicts"] = (
            [{"conflict_id": "cf1", "topic": "superseded_or_conflicting_source", "resolution": "derived_from_verified_exhibit"}]
            if has_rel_noise
            else []
        )
    if "hypotheses" not in case or not isinstance(case["hypotheses"], list):
        case["hypotheses"] = []
    if not case.get("obligations"):
        case["obligations"] = [{
            "obl_id": "ob1",
            "slot": str(case.get("task") or "task_answer"),
            "state": "held" if case.get("task") == "abstain" else "delivered",
        }]
    return flags


def backfill_r12_archive_bytes(
    raw_bytes: bytes,
    *,
    verify_python: bool = True,
    human_reviewer: str | None = None,
    review_date: str | None = None,
    cleared_rights_status: str | None = None,
    mark_unreviewed_legacy: bool = False,
) -> dict:
    """Safely upgrade legacy r12.1-zip/1 archives using only deterministic facts and live Python execution."""
    cleaned_raw = sanitize_r12_attribution_bytes(raw_bytes) or raw_bytes
    try:
        with zipfile.ZipFile(io.BytesIO(cleaned_raw), "r") as zf:
            members = {info.filename: zf.read(info.filename) for info in zf.infolist() if not info.is_dir()}
    except Exception as exc:
        return {"status": "corrupt_zip", "error": str(exc), "upgraded_bytes": None}

    if "manifest.json" not in members or "cases.jsonl" not in members:
        return {"status": "legacy_v21_unsupported", "error": "Missing manifest.json/cases.jsonl (non-r12.1)", "upgraded_bytes": None}

    manifest = json.loads(members["manifest.json"].decode("utf-8"))
    if manifest.get("format_version") != "r12.1-zip/1":
        return {"status": "legacy_v21_unsupported", "error": f"Unsupported format_version: {manifest.get('format_version')}", "upgraded_bytes": None}

    hash_field = "sha256" if isinstance(manifest.get("sha256"), dict) else "file_sha256"
    sha_map = dict(manifest.get(hash_field) or {})
    batch_id = str(manifest.get("batch_id") or "legacy")

    filled: set[str] = set()
    manifest_rights = str(manifest.get("rights_status") or "").strip()
    if cleared_rights_status and (not manifest_rights or PLACEHOLDER_RIGHTS_RE.match(manifest_rights)):
        manifest["rights_status"] = cleared_rights_status
        manifest_rights = cleared_rights_status
        filled.add("rights_status")

    m_tools, tools_changed = _honest_tools(manifest.get("tools_used"))
    if tools_changed:
        manifest["tools_used"] = m_tools
        filled.add("tools_used")
    needs_human_clearance = not manifest_rights or bool(PLACEHOLDER_RIGHTS_RE.match(manifest_rights))
    python_mismatch_cases: list[str] = []
    ungrounded_cases: list[str] = []

    raw_cases = [json.loads(ln) for ln in members["cases.jsonl"].decode("utf-8").splitlines() if ln.strip()]
    upgraded_cases: list[dict] = []
    by_id = {str(x.get("case_id") or ""): x for x in raw_cases}  # variants share the parent's family

    for c in raw_cases:
        cid = str(c.get("case_id") or "")
        ex_texts: dict[str, str] = {}
        for ex in c.get("exhibits") or []:
            if not isinstance(ex, dict):
                continue
            ex_id = str(ex.get("exhibit_id") or "")
            tpath = str(ex.get("text_path") or ex.get("path") or "")
            if tpath in members:
                ex_texts[ex_id] = members[tpath].decode("utf-8", errors="ignore")

        skill = str(c.get("skill") or "") or _infer_skill(c)
        c["skill"] = skill
        c["split"] = str(c.get("split") or "train")
        root = str(c.get("variant_of") or "").strip() or cid
        c["family_id"] = str(c.get("family_id") or by_id.get(root, {}).get("family_id") or f"legacy-{batch_id[:16]}-{root}")
        c["template_id"] = str(c.get("template_id") or f"legacy-tpl-{skill}")
        if not c.get("approach"):
            app, why = _infer_approach(c, skill)
            c["approach"] = app
            c["approach_why"] = why
        elif not c.get("approach_why"):
            c["approach_why"] = _infer_approach(c, skill)[1]

        c_rights = str(c.get("rights_status") or manifest_rights).strip()
        if c_rights and not PLACEHOLDER_RIGHTS_RE.match(c_rights):
            c["rights_status"] = c_rights
        else:
            needs_human_clearance = True

        if not c.get("tools_used"):
            m_tools = manifest.get("tools_used")
            c["tools_used"] = json.loads(json.dumps(m_tools)) if isinstance(m_tools, list) and m_tools else [{"name": UNRECORDED_TOOL_NAME, "purpose": "drafting"}]
            filled.add("case.tools_used")
        else:
            c_tools, c_changed = _honest_tools(c["tools_used"])
            if c_changed:
                c["tools_used"] = c_tools
                filled.add("case.tools_used")

        if human_reviewer and review_date and not c.get("review"):
            c["review"] = {"reviewer": human_reviewer, "date": review_date, "verdict": "approved"}
            filled.add("case.review")
        elif not isinstance(c.get("review"), dict) and mark_unreviewed_legacy:
            c["review"] = {"verdict": UNREVIEWED_LEGACY_VERDICT, "note": "legacy archive, no human review recorded"}
            filled.add("case.review_unreviewed_legacy")
        elif not isinstance(c.get("review"), dict):
            needs_human_clearance = True

        if verify_python:
            # Verify existing stdout against real sandbox before stamping any receipt
            calls = {
                str(tc.get("id") or ""): tc
                for m in (c.get("messages") or [])
                if m.get("role") == "assistant"
                for tc in (m.get("tool_calls") or [])
            }
            for tm in c.get("messages") or []:
                if tm.get("role") != "tool" or "execution_receipt" in tm:
                    continue
                tc = calls.get(str(tm.get("tool_call_id") or ""))
                if not tc:
                    continue
                tname = tc.get("name")
                args = tc.get("arguments") or {}
                if tname == "calc":
                    try:
                        rec = make_calc_receipt(str(args.get("expression") or ""), tool_call_id=tc.get("id"))
                        tm["execution_receipt"] = rec
                    except Exception:
                        python_mismatch_cases.append(cid)
                elif tname == "python.run":
                    live = run_python_code_sandbox(str(args.get("code") or ""))
                    recorded = str(tm.get("content") or "")
                    if _live_matches_record(live, recorded):
                        live["tool_call_id"] = tc.get("id")
                        tm["execution_receipt"] = live
                    else:
                        python_mismatch_cases.append(cid)

        case_flags = _backfill_case_grounding(c, ex_texts)
        if case_flags:
            ungrounded_cases.append(cid)
        upgraded_cases.append(c)

    new_cases_bytes = ("\n".join(json.dumps(c, ensure_ascii=False) for c in upgraded_cases) + "\n").encode("utf-8")
    members["cases.jsonl"] = new_cases_bytes
    sha_map["cases.jsonl"] = hashlib.sha256(new_cases_bytes).hexdigest()
    manifest[hash_field] = sha_map
    manifest["case_count"] = len(upgraded_cases)
    if not str(manifest.get("target_mix_tag") or "").strip():
        manifest["target_mix_tag"] = LEGACY_MIX_TAG
        filled.add("target_mix_tag")
    if filled:
        manifest["legacy_backfill"] = {"tool": "r12_legacy_backfill", "filled": sorted(filled)}
    members["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in sorted(members):
            zf.writestr(name, members[name])

    status = "upgraded"
    if python_mismatch_cases or needs_human_clearance or ungrounded_cases:
        status = "partial_needs_clearance"

    return {
        "status": status,
        "batch_id": batch_id,
        "case_count": len(upgraded_cases),
        "needs_human_clearance": needs_human_clearance,
        "python_mismatch_cases": sorted(set(python_mismatch_cases)),
        "ungrounded_cases": sorted(set(ungrounded_cases)),
        "filled": sorted(filled),
        "upgraded_bytes": buf.getvalue(),
    }


def _passes_validator(raw: bytes) -> bool:
    import r12_validator  # imported lazily: the validator imports this module's siblings

    try:
        return not (r12_validator.validate_r12_zip_bytes(raw, training_mode=True).get("defects") or [])
    except Exception:
        return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Backfill deterministic grounding and verified receipts into old r12.1 zips")
    parser.add_argument("--input-dir", required=True, help="Directory containing older .zip archives")
    parser.add_argument("--output-dir", default="", help="Optional directory to write upgraded .zip files")
    parser.add_argument("--report", default="", help="Optional JSON summary report path")
    parser.add_argument("--rights-status", default="", help="Explicit cleared rights_status after human review (e.g. cleared_original_work)")
    parser.add_argument("--reviewer", default="", help="Human reviewer ID to record on unreviewed cases")
    parser.add_argument("--review-date", default="", help="ISO review date YYYY-MM-DD (required with --reviewer)")
    parser.add_argument("--mark-unreviewed-legacy", action="store_true", help="Mark unreviewed cases review.verdict=unreviewed_legacy (training exports only) instead of inventing a reviewer")
    parser.add_argument("--rewrite-valid", action="store_true", help="Also rewrite archives that already pass r12_validator")
    parser.add_argument("--no-verify-python", action="store_true", help="Skip live Python sandbox verification")
    args = parser.parse_args(argv)

    in_dir = Path(args.input_dir)
    out_dir = Path(args.output_dir) if args.output_dir else None
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)

    results = []
    originals: dict[str, bytes] = {}
    for zp in sorted(in_dir.glob("*.zip")):
        originals[zp.name] = zp.read_bytes()
        if not args.rewrite_valid and _passes_validator(zp.read_bytes()):
            # Already passes today's gate: keep the original bytes (and SHA) untouched.
            if out_dir:
                (out_dir / zp.name).write_bytes(zp.read_bytes())
            results.append({"file": zp.name, "status": "unchanged_valid"})
            continue
        res = backfill_r12_archive_bytes(
            zp.read_bytes(),
            verify_python=not args.no_verify_python,
            human_reviewer=args.reviewer.strip() or None,
            review_date=args.review_date.strip() or None,
            cleared_rights_status=args.rights_status.strip() or None,
            mark_unreviewed_legacy=args.mark_unreviewed_legacy,
        )
        if out_dir and res.get("upgraded_bytes"):
            (out_dir / zp.name).write_bytes(res["upgraded_bytes"])
        results.append({k: v for k, v in res.items() if k != "upgraded_bytes"} | {"file": zp.name})

    if out_dir:
        write_provenance(in_dir, out_dir, {n: originals[n] for n in originals if (out_dir / n).is_file()})
    summary = {
        "total": len(results),
        "upgraded": sum(1 for r in results if r["status"] == "upgraded"),
        "unchanged_valid": sum(1 for r in results if r["status"] == "unchanged_valid"),
        "files": results,
    }
    if args.report:
        Path(args.report).write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
