"""Local reference upload worker. Python 3.10+. No network, model, or training required."""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
import zipfile
import zlib
from pathlib import Path

from archive_io import IntakeError, canonical_zip, digest, read_file, read_members, store_object
from diversity import assess_archive
from repairs import repair
from structure import validate

GENERATION_TIP = (
    "Keep the V21 format. Choose a different decision or problem and evidence that changes the "
    "solution method. For example, replace a fee calculation with reconciling two conflicting "
    "authorizations at a cutoff. Renaming people, translating the prompt, or changing only "
    "dates and amounts does not introduce a new independent workflow."
)
ACTIONS = {
    "REJECT": (409, "repeated_workflow", "This upload repeats work already present in this batch or the corpus."),
    "REVIEW": (422, "variation_review", "Some examples need review before publication."),
    "CONFLICT": (409, "identity_conflict", "The batch identity conflicts with a registered archive."),
}


def rows_of(raw):
    return [json.loads(line) for line in raw.decode("utf-8").split("\n") if line]


def role_pairs(rows):
    # Natural-language CHAT and executable SYNTH can express the same answer in different ways.
    # Treat contradictory canonical labels in deterministic roles as review evidence.
    for row in rows:
        if row["operation"] not in ("EXTRACT", "TRACE"):
            continue
        frame = [row["operation"], row["input"]]
        value = json.dumps(frame, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
        yield digest(value.encode()), digest(row["target"].encode())


def response(decision, code, message, http, **details):
    return dict(decision=decision, code=code, message=message, http_status=http, **details)


def screen(raw, store, mode="check"):
    """Run on a bounded private byte buffer. admit records candidate intake; baseline is operator-only."""
    if mode not in ("admit", "check", "baseline"):
        raise ValueError("invalid worker mode")
    root = Path(store)
    source_sha = digest(raw)
    report = {"source_sha256":source_sha, "mode":mode, "training_authorized":False}
    try:
        members, packaging = read_members(raw, root / "originals")
        if mode != "check":
            store_object(root / "originals", raw)
        fixed, changes, blocks = repair(members)
        events = packaging + changes
        report["events"] = events
        if blocks:
            return response("REVIEW", "repair_needed", "Review the listed defects before submitting a revision.", 422,
                            reasons=blocks, **report)
        issues = validate(fixed)
        if issues and mode != "baseline":
            return response("REVIEW", "incomplete_v21", "Repair the listed V21 wire or evidence issue before publishing.", 422,
                            reasons=issues, **report)
        if issues:
            report["historical_wire_issues"] = issues
        manifest = json.loads(fixed["MANIFEST.json"])
        cases = rows_of(fixed["CASES.jsonl"])
        rows = rows_of(fixed["ROLE-CANDIDATES.jsonl"])
        if not cases or not rows:
            raise IntakeError("historical index needs actual TRAIN cases and role rows")
        if (manifest.get("partition") != "train" or
                any(r.get("partition") != "train" for r in [*cases,*rows])):
            raise IntakeError("only author-supplied train-partition candidates enter this index")
        zipped = canonical_zip(fixed)
        repaired_sha = digest(zipped)
        report.update(batch_id=manifest["batch_id"], candidate_sha256=repaired_sha,
                      case_count=len(cases), role_row_count=len(rows))
        kwargs = dict(archive_sha256=source_sha, batch_id=manifest["batch_id"], cases=cases,
                      members=fixed, role_pairs=tuple(role_pairs(rows)))
        database = root / "diversity.sqlite"
        # Only the serialized admit is authoritative. A preview keeps rejected objects out of
        # the derivative store. A racing rejection may leave a private unreferenced object.
        review = [e for e in events if e.get("level") == "review"]
        assessment = assess_archive(database, mode="check", **kwargs)
        if mode == "baseline" or (mode == "admit" and assessment["decision"] == "PASS" and not review):
            store_object(root / "candidates", zipped)
            assessment = assess_archive(database, mode=mode, **kwargs)
        report["diversity"] = assessment
        conflicts = {c["input_sha256"] for c in assessment.get("role_conflicts", [])}
        if conflicts:
            report["conflict_rows"] = [
                dict(row_id=r["id"], case_id=r["case_id"], operation=r["operation"])
                for r in rows if any(inp in conflicts for inp, _ in role_pairs([r]))
            ]
        if assessment.get("idempotent"):
            return response("EXISTING", "already_indexed", "This batch is already indexed.", 200, **report)
        if mode == "baseline" and assessment.get("committed"):
            return response("BASELINED", "historical_index_only", "Historical content entered the comparison index.", 200,
                            **report)
        verdict = assessment["decision"]
        if verdict in ACTIONS:
            http, code, text = ACTIONS[verdict]
            return response(verdict, code, text, http, author_tip=GENERATION_TIP if code != "identity_conflict"
                            else "Check the existing batch and submit a corrected version through the revision workflow.",
                            **report)
        if verdict != "PASS":
            raise RuntimeError("unknown diversity verdict")
        if review:
            return response("REVIEW", "evidence_review", "Verify flagged evidence against the exact role input and resubmit.", 422,
                            **report)
        if mode == "admit" and not assessment.get("committed"):
            raise RuntimeError("intake commit was not confirmed")
        return response("PASS", "screened_candidate" if mode=="admit" else "preview_pass",
                        "Passed static screening for candidate intake.", 201 if mode=="admit" else 200, **report)
    except (ValueError, TypeError, KeyError, IndexError, RecursionError, RuntimeError, OverflowError,
            AttributeError, zipfile.BadZipFile, zlib.error, EOFError) as exc:
        # Runtime/worker faults are separated below from malformed user input.
        if isinstance(exc, RuntimeError) and not isinstance(exc, RecursionError):
            raise
        return response("REVIEW","invalid_archive","Archive could not be screened.",422,
                        reasons=[str(exc)[:400] or type(exc).__name__], **report)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("check","baseline","admit"))
    p.add_argument("archive", type=Path)
    p.add_argument("--store", required=True, type=Path, help="private reference worker storage directory")
    args = p.parse_args()
    try:
        result = screen(read_file(args.archive), args.store, args.mode)
    except IntakeError as exc:
        result = response("REVIEW","invalid_archive",str(exc),422)
    except (sqlite3.Error, OSError, RuntimeError) as exc:
        result = response("ERROR","worker_unavailable","Worker/storage unavailable; retry before publishing.",503,
                          error_class=type(exc).__name__)
    print(json.dumps(result,ensure_ascii=True,allow_nan=False))
    return 0 if result["http_status"] < 300 else (3 if result["http_status"] == 503 else 2)


if __name__ == "__main__":
    sys.exit(main())
