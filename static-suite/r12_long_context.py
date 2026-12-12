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
    style: str = "mixed",
) -> str:
    """Build a unique N-page technical dossier mixing prose clauses, tables, and calibration logs."""
    if total_pages < 2:
        raise ValueError("total_pages must be >= 2")
    rng = random.Random(seed)
    facts_by_page = facts_by_page or {}
    chapters = [
        ("Scope, Regulatory Clauses & Definitions", 2, max(3, total_pages // 5)),
        ("Technical Standards, Equations & Compliance Narrative", max(4, total_pages // 5 + 1), max(6, (total_pages * 2) // 5)),
        ("Subsystem Comparative Tables & Audit Matrices", max(7, (total_pages * 2) // 5 + 1), max(9, (total_pages * 7) // 10)),
        ("Errata, Field Revisions & Telemetry Appendages", max(10, (total_pages * 7) // 10 + 1), total_pages),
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
            lines.append("| Ref Code | Zone | Baseline | Measured | Unit | Compliance |")
            lines.append("| --- | --- | ---: | ---: | --- | --- |")
            for row in range(1, 9):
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


_DOMAIN_REPO_MODULES: list[tuple[str, str, str]] = [
    ("core", "tariff_rules", "Apply ceiling clamp to tariff duty inputs"),
    ("core", "relay_trip", "Validate substation overcurrent threshold bounds"),
    ("core", "dose_guard", "Clamp pharmacokinetic dosage ratio within safe limits"),
    ("core", "ledger_post", "Normalize double-entry posting amounts"),
    ("core", "dispatch_opt", "Bound microgrid ramp delta per interval"),
    ("core", "cache_evict", "Enforce positive TTL capacity limits"),
    ("core", "wal_replay", "Bound WAL replay batch sequence cursor"),
    ("core", "rate_quota", "Clamp sliding-window quota ceiling"),
    ("adapters", "hs_lookup", "Sanitize normalized HS tariff weight metric"),
    ("adapters", "breaker_sync", "Clamp breaker telemetry debounce window"),
    ("adapters", "pkce_store", "Validate PKCE code verifier window bounds"),
    ("adapters", "webhook_sig", "Bound HMAC replay skew tolerance window"),
    ("adapters", "otdr_filter", "Clamp optical attenuation dB reading"),
    ("adapters", "vlan_route", "Bound forwarding table hop metric"),
    ("adapters", "fx_close", "Normalize closing FX settlement delta"),
    ("adapters", "edi_parser", "Clamp fixed-width manifest weight field"),
    ("metrics", "audit_sink", "Record bounded audit anomaly counters"),
    ("metrics", "bess_soc", "Clamp battery state-of-charge percentage"),
    ("metrics", "assay_qc", "Bound Westgard control z-score drift"),
    ("metrics", "flow_solver", "Bound Hardy-Cross headloss convergence step"),
    ("metrics", "piezo_drift", "Clamp piezometer borehole pressure drift"),
    ("metrics", "cold_chain", "Enforce vaccine storage excursion floor"),
    ("metrics", "berth_alloc", "Clamp quay crane allocation utilization"),
    ("metrics", "retry_policy", "Bound exponential backoff jitter window"),
]


def scaffold_distractor_repo_files(num_modules: int = 18, *, seed: int = 202612) -> dict[str, str]:
    """Generate realistic domain-named distractor Python modules, configs, and unit tests (20-50 files)."""
    rng = random.Random(seed)
    pool = list(_DOMAIN_REPO_MODULES)
    rng.shuffle(pool)
    files: dict[str, str] = {
        "src/__init__.py": "",
        "src/core/__init__.py": "",
        "src/adapters/__init__.py": "",
        "src/metrics/__init__.py": "",
        "tests/__init__.py": "",
        "README.md": "# Service Workspace\n\nModular domain services, adapters, and telemetry verifiers.\n",
        "config/settings.json": '{"retries": 3, "timeout_ms": 2500, "strict_mode": true}\n',
    }
    for idx in range(num_modules):
        if idx < len(pool):
            pkg, mod_name, doc = pool[idx]
        else:
            pkg = ["core", "adapters", "metrics"][idx % 3]
            mod_name, doc = f"worker_policy_{idx}", "Normalize bounded domain telemetry value"
        threshold = 100 + idx * 7
        fn_name = f"clamp_{mod_name}"
        files[f"src/{pkg}/{mod_name}.py"] = (
            f'"""{doc}."""\n\n'
            f"DEFAULT_LIMIT = {threshold}\n\n\n"
            f"def {fn_name}(value: float) -> float:\n"
            f"    if value < 0:\n"
            f"        return 0.0\n"
            f"    return round(min(value, float(DEFAULT_LIMIT)), 4)\n"
        )
        if (idx + 1) % 3 == 0:
            files[f"tests/test_{mod_name}.py"] = (
                "import unittest\n"
                f"from src.{pkg}.{mod_name} import {fn_name}\n\n\n"
                f"class Test_{mod_name}(unittest.TestCase):\n"
                f"    def test_bounds(self):\n"
                f"        self.assertEqual({fn_name}(-5), 0.0)\n"
                f"        self.assertEqual({fn_name}(12.34567), 12.3457)\n\n\n"
                "if __name__ == '__main__':\n"
                "    unittest.main()\n"
            )
    return files
