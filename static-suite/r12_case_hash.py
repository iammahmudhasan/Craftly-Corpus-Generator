"""The server's case hash, so a batch can be checked against everything already uploaded.

Same value as raw_sha256 in supabase/functions/corpus-upload/r12_worker.ts (stored in
corpus_case_hashes): sha256 of JSON.stringify([task, visible, exhibitHashes, answer]),
where visible is [role, content ?? "", tool_calls ?? null(, reasoning_content)] per
message and exhibitHashes the sorted sha256 of each exhibit file's bytes.
"""
from __future__ import annotations

import hashlib
import json
import zipfile


def _js(value: object) -> object:
    """Numbers as JavaScript prints them: 3.0 -> 3."""
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return int(value)
    if isinstance(value, list):
        return [_js(v) for v in value]
    if isinstance(value, dict):
        return {k: _js(v) for k, v in value.items()}
    return value


def case_hash(case: dict, exhibit_bytes: dict[str, bytes]) -> str:
    """exhibit_bytes maps each exhibit path in the archive to its bytes."""
    ex = sorted(
        hashlib.sha256(exhibit_bytes[e["path"]]).hexdigest()
        for e in case.get("exhibits") or []
        if isinstance(e, dict) and e.get("path") in exhibit_bytes
    )
    visible = []
    for m in case.get("messages") or []:
        if not isinstance(m, dict):
            continue
        row = [m.get("role"), m.get("content") if m.get("content") is not None else "", m.get("tool_calls")]
        rc = m.get("reasoning_content")
        if isinstance(rc, str) and rc:
            row.append(rc)
        visible.append(row)
    payload = json.dumps(_js([case.get("task"), visible, ex, case.get("answer")]), ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def archive_case_hashes(zf: zipfile.ZipFile) -> list[str]:
    names = set(zf.namelist())
    cache: dict[str, bytes] = {}
    out = []
    for line in zf.read("cases.jsonl").decode("utf-8", "replace").splitlines():
        if not line.strip():
            continue
        case = json.loads(line)
        for e in case.get("exhibits") or []:
            p = e.get("path") if isinstance(e, dict) else None
            if p in names and p not in cache:
                cache[p] = zf.read(p)
        out.append(case_hash(case, cache))
    return out
