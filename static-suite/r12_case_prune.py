"""Drop the individual cases that fail r12_validator so the rest of an archive can train.

The validator rejects a whole archive at its first defective case, so one padded
exhibit or self-citation costs ~20 good cases. This tool removes the named case
(and any variants of it, plus its exhibits/programs), rewrites the manifest
hashes and validates again, up to --max-drops times. It only removes data; it
never edits a case. Run it on copies (e.g. after r12_legacy_backfill.py), never
on the stored originals.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

import r12_validator
from r12_provenance import write_provenance

_CASE_RE = re.compile(r"^Case ([^\s:/]+)")


def drop_case(raw: bytes, case_id: str) -> bytes:
    """Archive bytes without case_id, its variants and their files."""
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        members = {i.filename: zf.read(i.filename) for i in zf.infolist() if not i.is_dir()}
    manifest = json.loads(members["manifest.json"].decode("utf-8"))
    cases = [json.loads(ln) for ln in members["cases.jsonl"].decode("utf-8").splitlines() if ln.strip()]
    gone = {case_id} | {str(c.get("case_id")) for c in cases if c.get("variant_of") == case_id}
    cases = [c for c in cases if str(c.get("case_id")) not in gone]
    for name in list(members):
        if any(name.startswith((f"exhibits/{g}/", f"programs/{g}/")) for g in gone):
            del members[name]
    hash_field = "sha256" if isinstance(manifest.get("sha256"), dict) else "file_sha256"
    cases_bytes = ("\n".join(json.dumps(c, ensure_ascii=False) for c in cases) + "\n").encode("utf-8")
    members["cases.jsonl"] = cases_bytes
    sha_map = {k: v for k, v in (manifest.get(hash_field) or {}).items() if k in members}
    sha_map["cases.jsonl"] = hashlib.sha256(cases_bytes).hexdigest()
    manifest[hash_field] = sha_map
    manifest["case_count"] = len(cases)
    pruned = manifest.setdefault("pruned_cases", [])
    pruned.extend(sorted(gone))
    members["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in sorted(members):
            zf.writestr(name, members[name])
    return out.getvalue()


def prune_archive(raw: bytes, *, max_drops: int = 5, validate=None) -> dict:
    """Drop failing cases until the archive validates. status: valid | pruned | rejected."""
    validate = validate or (lambda b: r12_validator.validate_r12_zip_bytes(b, training_mode=True).get("defects") or [])
    dropped: list[str] = []
    while True:
        defects = validate(raw)
        if not defects:
            return {"status": "pruned" if dropped else "valid", "dropped": dropped, "bytes": raw}
        m = _CASE_RE.match(str(defects[0]))
        if not m or len(dropped) >= max_drops:
            return {"status": "rejected", "dropped": dropped, "defect": str(defects[0])[:300], "bytes": None}
        dropped.append(m.group(1))
        raw = drop_case(raw, m.group(1))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Drop failing cases so the rest of each r12.1 archive validates")
    ap.add_argument("--input-dir", required=True)
    ap.add_argument("--output-dir", required=True, help="Receives every archive that validates (pruned or not)")
    ap.add_argument("--max-drops", type=int, default=5, help="Reject an archive that needs more drops than this")
    ap.add_argument("--report", default="")
    args = ap.parse_args(argv)
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    files = []
    originals: dict[str, bytes] = {}
    for zp in sorted(Path(args.input_dir).glob("*.zip")):
        raw = zp.read_bytes()
        res = prune_archive(raw, max_drops=args.max_drops)
        if res["bytes"]:
            (out_dir / zp.name).write_bytes(res["bytes"])
            originals[zp.name] = raw
        files.append({"file": zp.name, **{k: v for k, v in res.items() if k != "bytes"}})
    summary = {
        "total": len(files),
        "valid": sum(f["status"] == "valid" for f in files),
        "pruned": sum(f["status"] == "pruned" for f in files),
        "rejected": sum(f["status"] == "rejected" for f in files),
        "cases_dropped": sum(len(f["dropped"]) for f in files if f["status"] == "pruned"),
        "files": files,
    }
    write_provenance(args.input_dir, out_dir, originals)
    if args.report:
        Path(args.report).write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "files"}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
