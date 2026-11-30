"""Framework-neutral adapter for the host's authenticated /corpus/upload route.

GET returns the current shared-store coverage and generation plan. POST accepts
a bounded application/zip body and attempts candidate admission through the same
store. The host authenticates and authorizes both methods, enforces Content-Type
(415 for other media) and the 32 MiB limit while streaming, and sends the returned
(status, payload) as JSON. Use the same private store path for every request.
Only host policy can set allow_match_ids=True or supply aggregate coverage targets.
The host should run screening in its bounded worker pool. This module installs
no server or network route. Source custody and datastore backfills are operator jobs.
"""

from pathlib import Path
import re
import sqlite3

from archive_io import TOTAL
from corpus_coverage import snapshot
from screen import GENERATION_TIP, screen

ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}\Z")
LIMIT = 12
WITNESSES = 3
UNAVAILABLE = (sqlite3.Error, OSError, RuntimeError, ValueError)
SCORE_FIELDS = {
    "user_bigram_jaccard": "request",
    "source_bigram_jaccard": "source",
    "workflow_bigram_jaccard": "workflow",
    "history_bigram_jaccard": "history",
    "mechanism_bigram_jaccard": "mechanism",
}


def clean(value, limit=350):
    return " ".join("".join(c if c.isprintable() else " " for c in str(value)).split())[:limit]


def ident(value):
    return isinstance(value, str) and bool(ID.fullmatch(value))


def summarize_events(events, levels):
    by_rule = {}
    for e in events:
        if e.get("level") not in levels:
            continue
        code = e.get("code", e.get("rule", "static_check"))
        item = by_rule.setdefault(code, {"code": code, "count": 0, "examples": []})
        item["count"] += 1
        if e.get("message"):
            item.setdefault("message", clean(e["message"]))
        example = {k: e[k] for k in ("row_id", "case_id") if ident(e.get(k))}
        if example and len(item["examples"]) < WITNESSES:
            item["examples"].append(example)
    return sorted(by_rule.values(), key=lambda i: (-i["count"], i["code"]))[:LIMIT]


def match_details(groups, batch, show_ids):
    items = []
    for group in groups[:LIMIT]:
        if not ident(group.get("case_id")):
            continue
        item = {"submitted_case_id": group["case_id"], "matches": []}
        if type(group.get("candidate_matches")) is int:
            item["candidate_match_count"] = group["candidate_matches"]
        for witness in group.get("matches", [])[:WITNESSES]:
            local = witness.get("batch_id") == batch
            match = {"scope": "this_upload" if local else "indexed_corpus",
                     "reason": clean(witness.get("reason", "The screened case projections overlap."))}
            if local and ident(witness.get("case_id")):
                match["submitted_peer_case_id"] = witness["case_id"]
            elif show_ids:
                if ident(witness.get("case_id")):
                    match["prior_case_id"] = witness["case_id"]
                if ident(witness.get("batch_id")):
                    match["prior_batch_id"] = witness["batch_id"]
            scores = {label: witness[k] for k, label in SCORE_FIELDS.items()
                      if type(witness.get(k)) in (float, int) and 0 <= witness[k] <= 1}
            if scores:
                match["similarity"] = scores
            if type(witness.get("same_exhibit_bytes")) is bool:
                match["same_exhibit_bytes"] = witness["same_exhibit_bytes"]
            item["matches"].append(match)
        items.append(item)
    return items


def format_upload(result, show_ids):
    status = result["http_status"]
    code = result["code"]
    out = {"code": code, "decision": result["decision"], "message": result["message"],
           "training_authorized": False}
    for key in ("batch_id", "source_sha256", "candidate_sha256", "case_count", "role_row_count"):
        if key in result:
            out[key] = result[key]
    events = result.get("events", [])
    repairs = summarize_events(events, {"repair"})
    warnings = summarize_events(events, {"advisory", "review"})
    if repairs:
        out["repairs"] = repairs
    if warnings:
        out["warnings"] = warnings
    if code in {"invalid_archive", "incomplete_v21", "repair_needed", "evidence_review"}:
        out["defects"] = [clean(s) for s in result.get("reasons", [])[:LIMIT]]
        out["next_action"] = "Correct the listed defect in the original V21 archive and submit a newly sealed revision."
    if result.get("author_tip"):
        out["next_action"] = clean(result["author_tip"], 650)
    div = result.get("diversity", {})
    if not div or result["decision"] == "EXISTING":
        return status, out
    exact = div.get("exact_duplicates", [])
    near = div.get("near_duplicates", [])
    conflicts = div.get("role_conflicts", [])
    if exact or near:
        out["overlap"] = {
            "exact_case_count": len(exact),
            "near_case_count": len(near),
            "exact": match_details(exact, result.get("batch_id"), show_ids),
            "near": match_details(near, result.get("batch_id"), show_ids),
        }
    if near and not exact and not conflicts:
        out.update(code="similar_workflow", message="The submitted cases resemble indexed work. Review the matched requests, sources, and solution methods.")
    if conflicts:
        conflict = {"input_count": len(conflicts)}
        incoming = result.get("conflict_rows", [])
        conflict["submitted_rows"] = [{k: r[k] for k in ("case_id", "row_id", "operation") if ident(r.get(k))}
                                      for r in incoming[:LIMIT]]
        if show_ids:
            conflict["prior_batch_ids"] = sorted({v for c in conflicts for v in c.get("stored_targets", {}).values() if ident(v)})[:LIMIT]
        out["role_target_conflict"] = conflict
        if not exact:
            out.update(code="conflicting_role_targets", message="Identical visible EXTRACT or TRACE input has conflicting targets.",
                       next_action="Compare the submitted targets with their source atoms and prior claim state. Correct the inconsistent supervision.")
    return status, out


def handle(method, store, *, raw=None, allow_match_ids=False, targets=None):
    """Serve one authenticated host request. This callable never accepts an import mode from the client."""
    method = method.upper() if isinstance(method, str) else ""
    if method not in {"GET", "POST"}:
        return 405, {"code": "method_not_allowed", "allow": ["GET", "POST"], "training_authorized": False}
    db = Path(store) / "diversity.sqlite"
    if method == "GET":
        try:
            coverage = snapshot(db, targets=targets, limit=LIMIT)
        except UNAVAILABLE:
            return 503, {"code": "coverage_unavailable", "message": "Coverage is unavailable. Retry this request.", "training_authorized": False}
        action = ("Choose an under-target group for the next new primary case." if coverage.get("suggested_gaps")
                  else "The indexed primary cases meet the configured targets. Choose a distinct decision or solution method.")
        return 200, {"code": "generation_plan", "coverage": coverage, "training_authorized": False,
                     "next_action": action,
                     "variation_guidance": GENERATION_TIP}

    if not isinstance(raw, bytes) or not raw:
        return 400, {"code": "zip_body_required", "message": "Send one nonempty application/zip body.", "training_authorized": False}
    if len(raw) > TOTAL:
        return 413, {"code": "upload_too_large", "message": "A V21 ZIP must fit within 32 MiB.", "training_authorized": False}
    try:
        screened = screen(raw, store, mode="admit")
    except UNAVAILABLE:
        return 503, {"code": "screening_unavailable", "message": "Screening or storage is unavailable. Retry the same upload.", "training_authorized": False}
    status, body = format_upload(screened, allow_match_ids is True)
    try:
        body["coverage"] = snapshot(db, targets=targets, limit=LIMIT)
    except UNAVAILABLE:
        # The serialized admission may have already committed. Preserve its actual
        # upload outcome and let the client retry only the harmless coverage read.
        body.update(coverage=None, coverage_status="unavailable", coverage_retry="GET /corpus/upload")
    return status, body


def disk_plan(directory, mirror_store, *, targets=None):
    """GET /corpus/upload for deployments with a mounted corpus disk.

    Reconcile inventory on demand, then read a single immutable generation.
    The host routes POST to handle() against its shared reconciled writable store.
    """
    from corpus_coverage import mirror_snapshot
    from mirror import scan
    try:
        scan(Path(directory), Path(mirror_store))
        view = mirror_snapshot(mirror_store, targets=targets, limit=LIMIT)
    except UNAVAILABLE:
        return 503, {"code":"disk_inventory_unavailable","training_authorized":False}
    ready = view["disk"]["complete"]
    return (200 if ready else 503), {
        "code":"generation_plan" if ready else "disk_inventory_incomplete",
        "disk":view["disk"], "coverage":view.get("inventory"), "training_authorized":False,
        "next_action":"Choose an under-covered workflow, then POST the ZIP to this same endpoint."
                      if ready else "Retry after storage reconciliation.",
        "variation_guidance":GENERATION_TIP,
    }
