"""Long-context (32K-128K+ token) dossier builder, token estimator, and multi-file repo scaffolder."""
from __future__ import annotations

import hashlib
import json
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
    style: str = "mixed",
    layout: str = "ops_handbook",
) -> str:
    """Build a unique N-page technical dossier across multiple realistic document layouts."""
    if total_pages < 2:
        raise ValueError("total_pages must be >= 2")
    rng = random.Random(seed)
    facts_by_page = facts_by_page or {}
    layout_headers = {
        "ops_handbook": ("Scope & Definitions", "Technical Standards", "Comparative Audit Matrices", "Telemetry & Revisions"),
        "regulatory_gazette": ("Statutory Mandate", "Amended Sections & Rules", "Schedule Compliance Tables", "Gazette Corrigenda & Logs"),
        "clinical_protocol": ("Inclusion & Triage Criteria", "Dosing & Contraindications", "Renal & Ward Reference Tables", "Safety Monitoring & Errata"),
        "customs_finance_schedule": ("Tariff Headings & Scope", "Valuation & Bonded Rules", "Rate & Surcharge Schedules", "Appellate Notes & Revisions"),
    }.get(layout, ("Scope & Definitions", "Technical Standards", "Comparative Tables", "Revisions & Logs"))
    chapters = [
        (layout_headers[0], 2, max(3, total_pages // 5)),
        (layout_headers[1], max(4, total_pages // 5 + 1), max(6, (total_pages * 2) // 5)),
        (layout_headers[2], max(7, (total_pages * 2) // 5 + 1), max(9, (total_pages * 7) // 10)),
        (layout_headers[3], max(10, (total_pages * 7) // 10 + 1), total_pages),
    ]

    pages: list[str] = []
    toc_lines = [
        f"[Page 1] {title} — Table of Contents",
        f"Document Control Hash: {hashlib.sha256(f'{title}:{total_pages}:{seed}'.encode()).hexdigest()[:12]} | Format: Multi-Modal Narrative & Tabular Dossier",
    ]
    for cname, s_pg, e_pg in chapters:
        if s_pg <= total_pages:
            toc_lines.append(f"  Chapter {cname}: [Page {s_pg}] through [Page {min(e_pg, total_pages)}]")
    for pg_num in sorted(facts_by_page):
        if pg_num != 1:
            toc_lines.append(f"  Key Addendum / Revision Reference: see [Page {pg_num}]")
    pages.append("\n".join(toc_lines))

    sectors = ["North-Corridor", "River-Basin", "Dockyard-Terminal", "Central-Substation", "Bay-West", "Highland-Grid", "Estuary-Gate"]
    units = ["kW", "L/min", "mg/L", "kPa", "ms", "ppm", "degC"]
    inspectors = ["Team-Alpha", "Audit-Cell-2", "QA-Unit-7", "Field-Ops-4", "Standards-Desk-9"]

    for pg in range(2, total_pages + 1):
        ch_name = next((c[0] for c in chapters if c[1] <= pg <= c[2]), "Field Records & Verification Appendix")
        lines = [f"[Page {pg}] {title} — {ch_name} (Section {pg // 5 + 1}.{pg % 5 + 1})"]
        mode = style if style in {"prose", "table", "log"} else ("prose" if pg % 3 == 0 else ("table" if pg % 3 == 1 else "log"))
        if mode == "prose":
            for para_i in range(1, 5):
                sec = sectors[(pg + para_i * 2) % len(sectors)]
                u = units[(pg * 3 + para_i) % len(units)]
                lim = round(rng.uniform(22.4, 91.8), 2)
                obs = round(lim * rng.uniform(0.74, 1.14), 2)
                code = f"CL-{pg:03d}.{para_i}"
                insp = inspectors[(pg + para_i * 2) % len(inspectors)]
                variant = (pg * 3 + para_i) % 5
                if variant == 0:
                    lines.append(
                        f"Clause {code} (Operational Directive): For {sec}, baseline capacity ceiling is set at {lim} {u}; "
                        f"bench verification cycle #{(pg + para_i) % 13 + 1} observed {obs} {u} under {insp}. "
                        f"{sec} সাইটের জন্য নির্ধারিত সর্বোচ্চ সীমা {lim} {u} এবং পর্যবেক্ষণকৃত মান {obs} {u} নথিভুক্ত হয়েছে।"
                    )
                elif variant == 1:
                    lines.append(
                        f"Policy Memo {code} ({sec}): Prior provisional limit of {round(lim + rng.uniform(1.8, 6.4), 2)} {u} was superseded in audit pass #{pg % 9 + 1}, "
                        f"establishing {obs} {u} nominal load under {insp}. সংশোধিত এই মান পরবর্তী অডিট পর্যন্ত কার্যকর থাকবে।"
                    )
                elif variant == 2:
                    lines.append(
                        f"Excursion Watch {code}: Transient variance at {sec} peaked near {obs} {u} against threshold {lim} {u}; "
                        f"{insp} completed drift calibration prior to sign-off."
                    )
                elif variant == 3:
                    lines.append(
                        f"ফিল্ড হ্যান্ডঅফ নোট {code} ({sec}): ডুয়াল-চ্যানেল যাচাইয়ে বর্তমান মান {obs} {u} (অনুমোদিত সীমা {lim} {u}) পাওয়া গেছে এবং {insp} কর্তৃক অনুমোদিত হয়েছে।"
                    )
                else:
                    lines.append(
                        f"Regulatory Addendum {code}: Compliance unit {insp} benchmarked {sec} at {obs} {u} versus statutory cap {lim} {u} with updated tolerance band."
                    )
        elif mode == "table":
            hdr_sets = {
                "regulatory_gazette": ("| Item Code | Division | Statutory Cap | Recorded | Unit | Disposition |", "| --- | --- | ---: | ---: | --- | --- |"),
                "clinical_protocol": ("| Protocol Row | Ward | Max Band | Patient Avg | Unit | Review |", "| --- | --- | ---: | ---: | --- | --- |"),
                "customs_finance_schedule": ("| HS Line | Port Zone | Base Duty | Audited | Unit | Clearance |", "| --- | --- | ---: | ---: | --- | --- |"),
            }.get(layout, ("| Ref Code | Zone | Baseline | Measured | Unit | Compliance |", "| --- | --- | ---: | ---: | --- | --- |"))
            lines.extend(hdr_sets)
            row_count = rng.randint(6, 10)
            for row in range(1, row_count + 1):
                sec = sectors[(pg * 2 + row * 3) % len(sectors)]
                u = units[(pg * 3 + row * 2) % len(units)]
                base_v = round(rng.uniform(16.4, 78.9), 2)
                meas_v = round(base_v + rng.uniform(-6.8, 7.2), 2)
                comp = "PASS" if meas_v <= base_v else "WATCH"
                lines.append(f"| TBL-{pg:03d}-{row:02d} | {sec} | {base_v} | {meas_v} | {u} | {comp} (Batch #{rng.randint(11, 98)}) |")
        else:
            log_templates = [
                "Inspection Note {lot}: Sector {sec} measured {val} {unit} during shift {sh} under {insp} ({status}).",
                "Telemetry Digest {lot}: Sensor bus at {sec} logged {val} {unit} (cycle #{sh}, reviewer {insp}, flag={status}).",
                "Shift Handoff {lot} [{sec}]: Verified bench reading {val} {unit} by {insp} — status {status}.",
                "অডিট লগ {lot}: {sec} সেক্টরে শিফট {sh}-এ প্রাপ্ত মান {val} {unit} ({insp}); অবস্থা {status}।",
            ]
            for row in range(1, 9):
                sec = sectors[(pg + row * 2) % len(sectors)]
                unit = units[(pg * 3 + row) % len(units)]
                val = round(rng.uniform(12.3, 96.7), 2)
                lot = f"REC-{pg:03d}-{row:02d}-{rng.randint(10, 99)}"
                status = "NOMINAL" if (pg + row) % 7 != 0 else "REVIEW_FLAGGED"
                insp = inspectors[(pg + row) % len(inspectors)]
                lines.append(log_templates[(pg + row) % len(log_templates)].format(lot=lot, sec=sec, val=val, unit=unit, sh=(pg + row) % 4 + 1, insp=insp, status=status))
        if pg in facts_by_page:
            for fact_line in facts_by_page[pg]:
                lines.append(fact_line)
        pages.append("\n".join(lines))

    return unicodedata.normalize("NFC", "\n\n".join(pages) + "\n")


_DOMAIN_PREFIXES = (
    "tx", "billing", "telemetry", "grid", "lab", "customs", "auth", "queue", "shard", "proxy",
    "cargo", "clinical", "nurse", "etp", "bess", "fhir", "silo", "rail", "port", "tariff", "audit", "cron",
)
_DOMAIN_NOUNS = (
    "router", "guard", "ledger", "evictor", "scheduler", "validator", "normalizer", "sampler",
    "reconciler", "parser", "aggregator", "dispatcher", "policy", "verifier", "filter", "budget",
    "index", "monitor", "scanner", "scaler",
)
_REPO_PKGS = ("services", "handlers", "adapters", "policies", "workers", "pipelines", "validators")


def scaffold_distractor_repo_files(
    num_modules: int = 18,
    *,
    seed: int = 202612,
    stack: str = "python",
) -> dict[str, str]:
    """Generate diverse, non-monoculture multi-file distractor modules across 440+ combinatorial names."""
    rng = random.Random(seed)
    all_names = [f"{p}_{n}" for p in _DOMAIN_PREFIXES for n in _DOMAIN_NOUNS]
    picked = rng.sample(all_names, k=min(num_modules, len(all_names)))
    ext = ".mjs" if stack == "node" else ".py"
    files: dict[str, str] = {
        "README.md": f"# Workspace #{rng.randint(1000, 9999)} ({stack})\n\nServices, CLI runners, adapters, and verification suites.\n",
        "config/runtime.json": json.dumps({"retries": rng.randint(2, 6), "timeout_ms": rng.choice([1200, 2000, 3500]), "stack": stack}, indent=2) + "\n",
        "config/service.yaml": (
            f"service:\n  stack: {stack}\n  max_retries: {rng.randint(2, 5)}\n  batch_size: {rng.choice([16, 32, 64])}\n"
        ),
    }
    if stack == "node":
        files["bin/cli.mjs"] = (
            "#!/usr/bin/env node\n"
            "export function parseFlags(argv) {\n"
            "  return Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));\n"
            "}\n"
        )
    else:
        files["src/__init__.py"] = ""
        files["tests/__init__.py"] = ""
        files["bin/__init__.py"] = ""
        files["bin/cli_entry.py"] = (
            "import argparse\n\n"
            "def parse_args(argv=None):\n"
            "    p = argparse.ArgumentParser()\n"
            "    p.add_argument('--dry-run', action='store_true')\n"
            "    return p.parse_args(argv)\n"
        )

    for idx, mod_name in enumerate(picked):
        pkg = _REPO_PKGS[idx % len(_REPO_PKGS)]
        lim = rng.randint(35, 480)
        flr = rng.choice([0.0, 0.5, 1.0])
        kind = (idx + seed) % 3
        if stack == "node":
            fn = f"eval_{mod_name}"
            files[f"src/{pkg}/{mod_name}{ext}"] = (
                f"export const LIMIT_{idx} = {lim};\n"
                f"export function {fn}(v) {{\n  return Math.max({flr}, Math.min(Number(v), LIMIT_{idx}));\n}}\n"
            )
            if (idx + 1) % 3 == 0:
                files[f"test/{mod_name}.test.mjs"] = (
                    "import test from 'node:test';\nimport assert from 'node:assert/strict';\n"
                    f"import {{ {fn} }} from '../src/{pkg}/{mod_name}.mjs';\n"
                    f"test('{mod_name}', () => {{ assert.equal({fn}({lim + 25}), {lim}); }});\n"
                )
            continue

        files.setdefault(f"src/{pkg}/__init__.py", "")
        kind = (idx + seed) % 4
        if kind == 0:
            fn = f"clamp_{mod_name}"
            code = (
                f"UPPER_BOUND = {lim}\n\n"
                f"def {fn}(value: float) -> float:\n"
                f"    if value <= {flr}:\n        return {flr}\n"
                f"    return round(min(value, float(UPPER_BOUND)), 4)\n"
            )
            check = f"        self.assertEqual({fn}(-5), {flr})\n        self.assertEqual({fn}(12.34567), 12.3457)\n"
        elif kind == 1:
            fn = f"within_{mod_name}_band"
            code = (
                f"MAX_TOLERANCE = {lim}\n\n"
                f"def {fn}(observed: float, baseline: float = 0.0) -> bool:\n"
                f"    return abs(observed - baseline) <= float(MAX_TOLERANCE)\n"
            )
            check = f"        self.assertTrue({fn}(10.0, 5.0))\n        self.assertFalse({fn}({lim + 50}, 0.0))\n"
        elif kind == 2:
            fn = f"remaining_{mod_name}_budget"
            code = (
                f"CAPACITY = {lim}\n\n"
                f"def {fn}(used: float) -> float:\n"
                f"    return round(max(0.0, float(CAPACITY) - max(0.0, used)), 4)\n"
            )
            check = f"        self.assertEqual({fn}({lim + 10}), 0.0)\n        self.assertEqual({fn}(5.0), {float(lim - 5)})\n"
        else:
            fn = f"{mod_name}_summary"
            code = (
                "from dataclasses import dataclass\n\n"
                f"@dataclass(frozen=True)\nclass {mod_name.title().replace('_', '')}Policy:\n"
                f"    limit: float = {float(lim)}\n    floor: float = {flr}\n\n"
                f"def {fn}(readings: list[float], policy: {mod_name.title().replace('_', '')}Policy | None = None) -> dict[str, float]:\n"
                f"    pol = policy or {mod_name.title().replace('_', '')}Policy()\n"
                "    clipped = [min(pol.limit, max(pol.floor, r)) for r in readings]\n"
                "    return {'count': float(len(clipped)), 'peak': max(clipped) if clipped else pol.floor}\n"
            )
            check = f"        self.assertEqual({fn}([1.0, {lim + 25}])['peak'], float({lim}))\n"
        files[f"src/{pkg}/{mod_name}.py"] = code
        if (idx + 1) % 3 == 0:
            files[f"tests/test_{mod_name}.py"] = (
                "import unittest\n"
                f"from src.{pkg}.{mod_name} import {fn}\n\n"
                f"class Test_{mod_name}(unittest.TestCase):\n"
                f"    def test_contract(self):\n{check}\n"
                "if __name__ == '__main__':\n    unittest.main()\n"
            )
    return files
