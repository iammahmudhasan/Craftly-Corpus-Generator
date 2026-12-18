"""Remember which downloaded archive a rewritten copy came from.

r12_legacy_backfill.py and r12_case_prune.py write changed copies, whose SHA-256
no longer matches the frozen training export. They record, next to the copies
(never inside an archive, where a contributor could forge it), a
provenance.json of {file name: SHA-256 of the original ZIP}. The exporters look
archives up in the quality manifest by that original SHA.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

PROVENANCE_FILE = "provenance.json"


def load_provenance(directory: str | Path) -> dict[str, str]:
    path = Path(directory) / PROVENANCE_FILE
    if not path.is_file():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    return {str(k): str(v) for k, v in data.items()} if isinstance(data, dict) else {}


def source_sha(directory: str | Path, name: str, raw: bytes) -> str:
    """SHA-256 of the original archive behind name (its own SHA when it was never rewritten)."""
    return load_provenance(directory).get(name) or hashlib.sha256(raw).hexdigest()


def write_provenance(in_dir: str | Path, out_dir: str | Path, names_to_raw: dict[str, bytes]) -> None:
    """Chain provenance: a copy of a copy still points at the first original."""
    upstream = load_provenance(in_dir)
    out = {n: upstream.get(n) or hashlib.sha256(raw).hexdigest() for n, raw in names_to_raw.items()}
    (Path(out_dir) / PROVENANCE_FILE).write_text(json.dumps(out, indent=2, sort_keys=True) + "\n", encoding="utf-8")
