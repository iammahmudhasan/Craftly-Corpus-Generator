"""Shared persistent HTTP worker and object-storage reconciler for Craftly static-suite.

Bridges the local Python static-suite (archive_io, repairs, structure, diversity,
corpus_coverage, mirror, screen, api_adapter) with Craftly's shared persistent
corpus store and object storage (via cursor pagination or mounted disk mirror).
"""
from __future__ import annotations

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
import threading
import time
import urllib.parse
import uuid

import api_adapter
from archive_io import IntakeError, TOTAL, digest, read_members, store_object
from corpus_coverage import AXES, DEFAULT_TARGETS, KEYWORDS, label, snapshot
from diversity import assess_archive
from repairs import repair
from screen import GENERATION_TIP, screen
from structure import validate

REPEAT_AUTHOR_MESSAGE = (
    "This ZIP repeats a workflow already present in the corpus. The response lists the "
    "affected cases and the reason for the match. Keep the useful parts, choose one of "
    "the under-covered groups, and design a different decision or evidence pattern. "
    "Changing only names or amounts will give the same result. If the new case really "
    "requires a different method, describe that difference for review."
)

# Novelty dimensions encouraged in generation hints beyond literal wording
NOVELTY_DIMENSIONS = (
    "decision",
    "source_of_authority",
    "evidence_conflict",
    "verification_method",
)


def extract_novelty_axes(cases: list[dict], members: dict[str, bytes]) -> dict:
    """Summarize semantic novelty hooks (decision, authority, conflict, verification method)."""
    decisions = set()
    authorities = set()
    conflict_types = set()
    methods = set()
    for case in cases:
        if case.get("status"):
            decisions.add(str(case["status"]))
        for ex in case.get("exhibits", []):
            if ex.get("authority") is not None:
                authorities.add(str(ex["authority"]))
        lpath = case.get("ledger_path")
        if lpath and lpath in members:
            ledger = json.loads(members[lpath])
            for t in ledger.get("tensions", []):
                if t.get("type"):
                    conflict_types.add(str(t["type"]))
            for c in ledger.get("claims", []):
                if c.get("source"):
                    methods.add(str(c["source"]))
    return {
        "decisions": sorted(decisions),
        "sources_of_authority": sorted(authorities),
        "evidence_conflicts": sorted(conflict_types),
        "verification_methods": sorted(methods),
    }


class StorageReconciler:
    """Reconciles object storage cursor pages + manifest audit into one shared store."""

    def __init__(self, store_dir: str | Path, *, max_upload_bytes: int = 204_800) -> None:
        self.store_dir = Path(store_dir)
        self.store_dir.mkdir(parents=True, exist_ok=True)
        self.max_upload_bytes = max_upload_bytes
        self._lock = threading.RLock()
        self.state_path = self.store_dir / "reconciliation.json"
        self.events_path = self.store_dir / "events.jsonl"
        self.db_path = self.store_dir / "diversity.sqlite"
        self.published_path = self.store_dir / "published_catalog.json"

    def _record_event(self, event_type: str, batch_id: str | None = None, **details) -> str:
        event_id = str(uuid.uuid4())
        entry = {
            "event_id": event_id,
            "event_type": event_type,
            "batch_id": batch_id,
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            **details,
        }
        with self.events_path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        return event_id

    def _load_published(self) -> dict:
        if not self.published_path.exists():
            return {"next_seq": 1, "items": []}
        return json.loads(self.published_path.read_text(encoding="utf-8"))

    def _save_published(self, data: dict) -> None:
        tmp = self.published_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.published_path)

    def _load_reconciliation(self) -> dict:
        if not self.state_path.exists():
            return {
                "index_status": "ready",
                "last_reconciled_at": None,
                "storage_objects_count": 0,
                "indexed_archives_count": 0,
                "missing_archives": [],
                "unindexed_archives": [],
                "removed_archives": [],
                "audit_ok": True,
            }
        return json.loads(self.state_path.read_text(encoding="utf-8"))

    def _save_reconciliation(self, state: dict) -> None:
        tmp = self.state_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.state_path)

    def reconcile_from_object_storage(self, fetch_page_fn, *, eval_digests: set[str] | None = None) -> dict:
        """Enumerate every cursor page of object storage, verify immutable bytes, and audit manifest."""
        with self._lock:
            eval_digests = eval_digests or set()
            seen_objects: dict[str, dict] = {}
            cursor = None
            scan_complete = True
            unindexed: list[dict] = []

            try:
                while True:
                    page = fetch_page_fn(cursor)
                    for item in page.get("archives", []):
                        raw = item["bytes"]
                        sha = digest(raw)
                        if sha in eval_digests:
                            continue  # Keep evaluation data strictly out of TRAIN index
                        if item.get("sha256") and item["sha256"] != sha:
                            raise IntakeError(f"Immutable byte mismatch for {item.get('batch_id')}")
                        seen_objects[item["batch_id"]] = {
                            "batch_id": item["batch_id"],
                            "sha256": sha,
                            "bytes": raw,
                            "corpus_seq": item.get("corpus_seq"),
                            "original_filename": item.get("original_filename", f"{item['batch_id']}.zip"),
                        }
                    cursor = page.get("next_cursor")
                    if not cursor:
                        break
            except Exception as exc:
                scan_complete = False
                state = self._load_reconciliation()
                state.update(
                    index_status="stale" if state.get("last_reconciled_at") else "partial",
                    audit_ok=False,
                    error=str(exc)[:300],
                )
                self._save_reconciliation(state)
                self._record_event("reconcile_failed", error=str(exc)[:300])
                return state

            catalog = self._load_published()
            existing_by_batch = {it["batch_id"]: it for it in catalog["items"]}
            removed_batches = sorted(set(existing_by_batch) - set(seen_objects))

            # If storage had removals or replacements, rebuild the authoritative SQLite index cleanly
            needs_rebuild = bool(removed_batches) or any(
                existing_by_batch[b]["source_sha256"] != seen_objects[b]["sha256"]
                for b in (set(existing_by_batch) & set(seen_objects))
            )

            if needs_rebuild and self.db_path.exists():
                self.db_path.unlink()
                existing_by_batch = {}
                catalog = {"next_seq": 1, "items": []}

            for batch_id, obj in seen_objects.items():
                if batch_id in existing_by_batch:
                    continue
                res = screen(obj["bytes"], self.store_dir, mode="baseline")
                if res["decision"] not in ("BASELINED", "EXISTING"):
                    unindexed.append({"batch_id": batch_id, "code": res["code"], "reasons": res.get("reasons", [])})
                    continue
                seq = obj.get("corpus_seq")
                if not isinstance(seq, int) or seq <= 0:
                    seq = catalog["next_seq"]
                    catalog["next_seq"] = max(catalog["next_seq"] + 1, seq + 1)
                else:
                    catalog["next_seq"] = max(catalog["next_seq"], seq + 1)
                catalog["items"].append(
                    {
                        "corpus_seq": seq,
                        "batch_id": batch_id,
                        "source_sha256": res["source_sha256"],
                        "candidate_sha256": res.get("candidate_sha256"),
                        "original_filename": obj["original_filename"],
                    }
                )
                self._record_event("reconciled_addition", batch_id=batch_id, corpus_seq=seq)

            for rem in removed_batches:
                self._record_event("reconciled_removal", batch_id=rem)

            catalog["items"].sort(key=lambda r: r["corpus_seq"])
            self._save_published(catalog)

            index_status = "ready" if (scan_complete and not unindexed) else "partial"
            state = {
                "index_status": index_status,
                "last_reconciled_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "storage_objects_count": len(seen_objects),
                "indexed_archives_count": len(catalog["items"]),
                "missing_archives": [],
                "unindexed_archives": unindexed,
                "removed_archives": removed_batches,
                "audit_ok": index_status == "ready",
            }
            self._save_reconciliation(state)
            self._record_event("reconcile_completed", index_status=index_status, count=len(catalog["items"]))
            return state

    def audit_against_storage(self, expected_batch_digests: dict[str, str]) -> dict:
        """Verify indexed manifest matches live storage objects; mark partial/stale if out of sync."""
        with self._lock:
            catalog = self._load_published()
            indexed = {it["batch_id"]: it["source_sha256"] for it in catalog["items"]}
            unindexed = sorted(set(expected_batch_digests) - set(indexed))
            removed = sorted(set(indexed) - set(expected_batch_digests))
            replaced = sorted(
                b for b in (set(indexed) & set(expected_batch_digests))
                if indexed[b] != expected_batch_digests[b]
            )
            in_sync = not (unindexed or removed or replaced)
            state = self._load_reconciliation()
            if not in_sync:
                state["index_status"] = "stale" if state.get("last_reconciled_at") else "partial"
                state["unindexed_archives"] = unindexed
                state["removed_archives"] = removed
                state["missing_archives"] = replaced
                state["audit_ok"] = False
                self._save_reconciliation(state)
            return state

    def get_plan(self, *, targets=None, limit: int = 12, after_family: str = "", after_domain: str = ""):
        with self._lock:
            state = self._load_reconciliation()
            ready = state["index_status"] == "ready"
            coverage = snapshot(
                self.db_path,
                targets=targets,
                limit=limit,
                after_family=after_family,
                after_domain=after_domain,
            )
            if not ready:
                coverage["suggested_gaps"] = []
                coverage["under_target_groups"] = None
                return 503, {
                    "code": "index_incomplete",
                    "index_status": state["index_status"],
                    "last_reconciled_at": state["last_reconciled_at"],
                    "publication_withheld": True,
                    "missing_archives": state.get("missing_archives", []),
                    "unindexed_archives": state.get("unindexed_archives", []),
                    "removed_archives": state.get("removed_archives", []),
                    "coverage": coverage,
                    "training_authorized": False,
                    "next_action": "Index scan is partial or stale. Publication is withheld until missing archives are reconciled.",
                }

            gaps = coverage.get("suggested_gaps", [])
            target_population = gaps[0] if gaps else None
            return 200, {
                "code": "generation_plan",
                "index_status": state["index_status"],
                "last_reconciled_at": state["last_reconciled_at"],
                "publication_withheld": False,
                "target_population": target_population,
                "coverage": coverage,
                "training_authorized": False,
                "next_action": (
                    "Choose an under-target group for the next new primary case."
                    if gaps
                    else "Configured targets are met. Design a workflow with a distinct decision, authority, evidence conflict, or verification method."
                ),
                "variation_guidance": GENERATION_TIP,
            }

    def post_zip(
        self,
        raw: bytes,
        *,
        original_filename: str = "corpus.zip",
        allow_match_ids: bool = False,
        caller_id: str | None = None,
        targets=None,
        simulate_interrupt_after_stage: bool = False,
    ):
        with self._lock:
            state = self._load_reconciliation()
            if state["index_status"] != "ready":
                return 503, {
                    "code": "index_incomplete",
                    "index_status": state["index_status"],
                    "last_reconciled_at": state["last_reconciled_at"],
                    "publication_withheld": True,
                    "training_authorized": False,
                    "message": "Publication withheld while corpus index is partial or stale.",
                }
            if not isinstance(raw, bytes) or not raw:
                return 400, {"code": "zip_body_required", "message": "Send one nonempty application/zip body.", "training_authorized": False}
            if len(raw) > self.max_upload_bytes:
                return 413, {"code": "upload_too_large", "message": f"Archive exceeds {self.max_upload_bytes} bytes limit.", "training_authorized": False}

            catalog = self._load_published()
            lower_name = original_filename.lower()

            # Stage original bytes privately before screening
            source_sha = digest(raw)
            store_object(self.store_dir / "originals", raw)
            self._record_event("staged_upload", source_sha256=source_sha, caller_id=caller_id)

            if simulate_interrupt_after_stage:
                self._record_event("interrupted_before_commit", source_sha256=source_sha)
                raise RuntimeError("Simulated interruption between private staging and commit")

            screened = screen(raw, self.store_dir, mode="admit")
            status, body = api_adapter.format_upload(screened, allow_match_ids)

            if screened["decision"] == "EXISTING":
                existing = next((it for it in catalog["items"] if it["batch_id"] == screened["batch_id"]), None)
                body["idempotent"] = True
                body["corpus_seq"] = existing["corpus_seq"] if existing else None
                body["next_generation_hint"] = GENERATION_TIP
                body["coverage"] = snapshot(self.db_path, targets=targets, limit=12)
                return 200, body

            if screened["decision"] == "REJECT":
                body["message"] = REPEAT_AUTHOR_MESSAGE
                body["affected_cases"] = [g.get("case_id") for g in screened.get("diversity", {}).get("exact_duplicates", [])]
                body["next_generation_hint"] = GENERATION_TIP
                body["coverage"] = snapshot(self.db_path, targets=targets, limit=12)
                self._record_event("rejected_duplicate", batch_id=screened.get("batch_id"), source_sha256=source_sha)
                return status, body

            if screened["decision"] == "PASS":
                # Keep unique filename rule intact
                if any(it["original_filename"].lower() == lower_name for it in catalog["items"]):
                    # Rollback newly inserted batch from SQLite so rejected filename stays out of corpus
                    with sqlite3.connect(self.db_path) as db:
                        db.execute("PRAGMA foreign_keys=ON")
                        db.execute("DELETE FROM div_keys WHERE cid IN (SELECT cid FROM div_cases WHERE batch=?)", (screened["batch_id"],))
                        db.execute("DELETE FROM coverage_roots WHERE cid IN (SELECT cid FROM div_cases WHERE batch=?)", (screened["batch_id"],))
                        db.execute("DELETE FROM div_cases WHERE batch=?", (screened["batch_id"],))
                        db.execute("DELETE FROM div_roles WHERE batch=?", (screened["batch_id"],))
                        db.execute("DELETE FROM div_archives WHERE batch=?", (screened["batch_id"],))
                        db.commit()
                    return 409, {
                        "code": "duplicate_filename",
                        "decision": "REJECT",
                        "message": "Duplicate filename already exists in published corpus.",
                        "training_authorized": False,
                    }

                seq = catalog["next_seq"]
                catalog["next_seq"] += 1
                catalog["items"].append(
                    {
                        "corpus_seq": seq,
                        "batch_id": screened["batch_id"],
                        "source_sha256": source_sha,
                        "candidate_sha256": screened["candidate_sha256"],
                        "original_filename": original_filename,
                        "uploaded_by": caller_id,
                    }
                )
                self._save_published(catalog)
                state["indexed_archives_count"] = len(catalog["items"])
                state["storage_objects_count"] = len(catalog["items"])
                state["last_reconciled_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                self._save_reconciliation(state)

                members, _ = read_members(raw, self.store_dir / "originals")
                fixed, _, _ = repair(members)
                cases = [json.loads(line) for line in fixed["CASES.jsonl"].decode("utf-8").split("\n") if line]
                body["corpus_seq"] = seq
                body["filename"] = f"corpus_{seq:06d}.zip"
                body["novelty"] = extract_novelty_axes(cases, fixed)
                body["next_generation_hint"] = GENERATION_TIP
                event_id = self._record_event("published_candidate", batch_id=screened["batch_id"], corpus_seq=seq)
                body["event_id"] = event_id

            body["coverage"] = snapshot(self.db_path, targets=targets, limit=12)
            return status, body


def serve(store_dir: Path, host: str = "127.0.0.1", port: int = 8787) -> None:
    gateway = StorageReconciler(store_dir)

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code: int, payload: dict) -> None:
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/health":
                self._send(200, {"ok": True, "service": "craftly-static-worker"})
                return
            qs = urllib.parse.parse_qs(parsed.query)
            limit = int((qs.get("limit") or ["12"])[0])
            after_family = (qs.get("after_family") or [""])[0]
            after_domain = (qs.get("after_domain") or [""])[0]
            status, payload = gateway.get_plan(limit=limit, after_family=after_family, after_domain=after_domain)
            self._send(status, payload)

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length") or "0")
            body = self.rfile.read(length) if length > 0 else b""
            filename = self.headers.get("X-Original-Filename") or "corpus.zip"
            allow_ids = self.headers.get("X-Allow-Match-Ids") == "true"
            status, payload = gateway.post_zip(body, original_filename=filename, allow_match_ids=allow_ids)
            self._send(status, payload)

    server = ThreadingHTTPServer((host, port), Handler)
    server.serve_forever()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--store", required=True, type=Path)
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8787)
    args = p.parse_args()
    serve(args.store, host=args.host, port=args.port)
