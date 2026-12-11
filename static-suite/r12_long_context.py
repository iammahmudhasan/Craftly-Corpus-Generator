"""Long-context (32K-128K+ token) dossier builder, token estimator, and multi-file repo scaffolder."""
from __future__ import annotations

import hashlib
import random
import re
import unicodedata

_NON_ASCII_RE = re.compile(r"[^\x00-\x7F]")


def estimate_tokens(text: str) -> int:
    """Approximate token count across English/code (~4 chars/tok) and Bangla (~1.8 chars/tok)."""
    if not text:
        return 0
    non_ascii = len(_NON_ASCII_RE.findall(text))
    ascii_chars = len(text) - non_ascii
    return int(round(ascii_chars / 4.0 + non_ascii / 1.8))


def build_multipage_dossier(
    title: str,
    total_pages: int,
    *,
    facts_by_page: dict[int, list[str]] | None = None,
    seed: int = 202612,
) -> str:
    """Build a unique N-page technical dossier (`[Page 1]`..`[Page N]`) with zero repeated boilerplate lines."""
    if total_pages < 2:
        raise ValueError("total_pages must be >= 2")
    rng = random.Random(seed)
    facts_by_page = facts_by_page or {}
    chapters = [
        ("Scope, Definitions & Baseline Parameters", 2, max(3, total_pages // 6)),
        ("System Architecture & Primary Telemetry Logs", max(4, total_pages // 6 + 1), max(6, total_pages // 2)),
        ("Subsystem Audit Tables & Calibration Records", max(7, total_pages // 2 + 1), max(9, (total_pages * 4) // 5)),
        ("Errata, Field Revisions & Closing Schedule", max(10, (total_pages * 4) // 5 + 1), total_pages),
    ]

    pages: list[str] = []
    toc_lines = [
        f"[Page 1] {title} — Table of Contents",
        f"Document Control Hash: {hashlib.sha256(f'{title}:{total_pages}:{seed}'.encode()).hexdigest()[:12]}",
    ]
    for cname, s_pg, e_pg in chapters:
        if s_pg <= total_pages:
            toc_lines.append(f"  Chapter {cname}: [Page {s_pg}] through [Page {min(e_pg, total_pages)}]")
    for pg_num in sorted(facts_by_page):
        if pg_num != 1:
            toc_lines.append(f"  Key Addendum / Revision Reference: see [Page {pg_num}]")
    pages.append("\n".join(toc_lines))

    sectors = ["North", "River-West", "Dockyard", "Central-Hub", "Substation-B", "Highland", "Estuary"]
    units = ["kW", "L/min", "mg/L", "kPa", "ms", "ppm", "degC"]
    for pg in range(2, total_pages + 1):
        ch_name = next((c[0] for c in chapters if c[1] <= pg <= c[2]), "Field Records & Verification Appendix")
        lines = [f"[Page {pg}] {title} — {ch_name} (Sheet {pg} of {total_pages})"]
        # Generate distinct per-page records so no boilerplate lines ever repeat across pages
        for row in range(1, 9):
            sec = sectors[(pg + row) % len(sectors)]
            unit = units[(pg * 3 + row) % len(units)]
            val = round(14.2 + ((pg * 17 + row * 31 + rng.randint(1, 9)) % 840) / 10.0, 2)
            lot = f"REC-{pg:03d}-{row:02d}-{((pg * 7 + row * 13) % 89) + 10}"
            status = "NOMINAL" if (pg + row) % 7 != 0 else "REVIEW_FLAGGED"
            lines.append(
                f"Record {lot} | Sector={sec} | Reading={val} {unit} | Inspector=Team-{((pg + row) % 19) + 1} | Status={status}"
            )
        if pg in facts_by_page:
            for fact_line in facts_by_page[pg]:
                lines.append(fact_line)
        pages.append("\n".join(lines))

    return unicodedata.normalize("NFC", "\n\n".join(pages) + "\n")


def scaffold_distractor_repo_files(num_modules: int = 18) -> dict[str, str]:
    """Generate realistic distractor Python modules, configs, and unit tests to scale repos to 20-50 files."""
    files: dict[str, str] = {
        "src/__init__.py": "",
        "src/core/__init__.py": "",
        "src/adapters/__init__.py": "",
        "src/metrics/__init__.py": "",
        "tests/__init__.py": "",
        "README.md": "# Service Workspace\n\nModular telemetry & ledger processing workspace.\n",
        "config/settings.json": '{"retries": 3, "timeout_ms": 2500, "strict_mode": true}\n',
    }
    subpkgs = ["core", "adapters", "metrics"]
    for idx in range(1, num_modules + 1):
        pkg = subpkgs[idx % len(subpkgs)]
        mod_name = f"module_{idx:02d}"
        threshold = 100 + idx * 7
        files[f"src/{pkg}/{mod_name}.py"] = (
            f'"""Workspace helper {pkg}.{mod_name}."""\n\n'
            f"DEFAULT_LIMIT = {threshold}\n\n\n"
            f"def normalize_metric_{idx}(value: float) -> float:\n"
            f"    if value < 0:\n"
            f"        return 0.0\n"
            f"    return round(min(value, float(DEFAULT_LIMIT)), 4)\n"
        )
        if idx % 3 == 0:
            files[f"tests/test_{mod_name}.py"] = (
                "import unittest\n"
                f"from src.{pkg}.{mod_name} import normalize_metric_{idx}\n\n\n"
                f"class TestModule{idx}(unittest.TestCase):\n"
                f"    def test_clamp(self):\n"
                f"        self.assertEqual(normalize_metric_{idx}(-5), 0.0)\n"
                f"        self.assertEqual(normalize_metric_{idx}(12.34567), 12.3457)\n\n\n"
                "if __name__ == '__main__':\n"
                "    unittest.main()\n"
            )
    return files
