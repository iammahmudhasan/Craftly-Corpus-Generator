"""Applies a frozen training export (website → Case Review → Training set) to local archives.

The selection rule lives in SQL (public.create_training_export); this module only reads its
output. A manifest is one or more pages from the CLI endpoint
``corpus-cli?action=training_manifest&export_id=<id>`` (each page has ``export`` and ``items``).

Per archive (matched by the SHA-256 of the ZIP bytes):
  * a case listed in ``cases`` uses its own ``include`` / ``weight`` (human review);
  * any other case is kept with ``unreviewed_weight`` (0 means "drop unreviewed cases");
  * an archive missing from the export is dropped entirely.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class CaseDecision:
    include: bool
    weight: float
    reason: str


class QualityManifest:
    def __init__(self, export: dict, items: list[dict]):
        self.export = export
        self._by_sha: dict[str, dict] = {}
        for item in items:
            sha = str(item.get("sha256") or "").lower()
            if len(sha) == 64:
                self._by_sha[sha] = item

    def __len__(self) -> int:
        return len(self._by_sha)

    def archive(self, zip_bytes: bytes, source_sha256: str | None = None) -> dict | None:
        """Export decision for an archive; source_sha256 names the original of a rewritten copy."""
        return self._by_sha.get(source_sha256 or hashlib.sha256(zip_bytes).hexdigest())

    @staticmethod
    def decide(item: dict | None, case_id: str) -> CaseDecision:
        if item is None:
            return CaseDecision(False, 0.0, "not_in_export")
        for c in item.get("cases") or []:
            if str(c.get("case_id")) == case_id:
                return CaseDecision(bool(c.get("include")), float(c.get("weight") or 0), str(c.get("reason") or "reviewed"))
        weight = float(item.get("unreviewed_weight") or 0)
        if weight <= 0:
            return CaseDecision(False, 0.0, "unreviewed_excluded")
        return CaseDecision(True, weight, f"unreviewed_{item.get('tier') or 'unknown'}")


def merge_pages(pages: list[dict]) -> dict:
    """Joins CLI manifest pages into one document; all pages must belong to the same export."""
    if not pages:
        raise ValueError("No manifest pages given.")
    export = pages[0].get("export") or {}
    items: dict[int, dict] = {}
    for page in pages:
        if (page.get("export") or {}).get("id") != export.get("id"):
            raise ValueError("Manifest pages come from different exports.")
        for item in page.get("items") or []:
            clean = {k: v for k, v in item.items() if k != "download_url"}
            items[int(clean["corpus_seq"])] = clean
    return {"export": export, "items": [items[k] for k in sorted(items)]}


def load_manifest(path: str | Path) -> QualityManifest:
    """Reads a merged manifest, a single CLI page, or a JSON list of pages."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    doc = merge_pages(data) if isinstance(data, list) else data
    if not isinstance(doc, dict) or not isinstance(doc.get("items"), list):
        raise ValueError(f"{path} is not a training manifest.")
    return QualityManifest(doc.get("export") or {}, doc["items"])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Merge CLI training-manifest pages into one manifest file")
    ap.add_argument("pages", nargs="+", help="JSON files saved from corpus-cli?action=training_manifest")
    ap.add_argument("-o", "--out", required=True, help="Merged manifest path")
    args = ap.parse_args(argv)
    pages = [json.loads(Path(p).read_text(encoding="utf-8")) for p in args.pages]
    merged = merge_pages(pages)
    Path(args.out).write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    expected = (merged["export"] or {}).get("archive_count")
    print(json.dumps({"archives": len(merged["items"]), "expected": expected, "complete": expected == len(merged["items"])}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
