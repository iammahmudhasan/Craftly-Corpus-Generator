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
    """Build a prose-majority N-page technical dossier (>=65% narrative prose, <18% tables, zero linear templates)."""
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
        if style in {"prose", "table", "log"}:
            mode = style
        elif pg % 6 == 1:
            mode = "table"
        elif pg % 6 == 4:
            mode = "log"
        else:
            mode = "prose"

        if mode == "prose":
            for para_i in range(1, 5):
                sec = sectors[(pg + para_i + rng.randint(0, 2)) % len(sectors)]
                u = units[(pg * 2 + para_i) % len(units)]
                lim = round(18.0 + rng.uniform(5.2, 74.8), 2)
                obs = round(lim * rng.uniform(0.71, 1.09), 2)
                code = f"CL-{pg:03d}.{para_i}"
                insp = inspectors[(pg + para_i) % len(inspectors)]
                variant = (pg + para_i) % 5
                if variant == 0:
                    lines.append(
                        f"Clause {code} (Operational Directive): At {sec}, operating ceiling is {lim} {u}; "
                        f"verification cycle #{pg % 11 + 1} recorded {obs} {u} under {insp}, requiring continuous drift logging across shift handovers. "
                        f"{sec} সাইটের অনুমোদিত সীমা {lim} {u} এবং পর্যবেক্ষিত মান {obs} {u} নথিভুক্ত হয়েছে।"
                    )
                elif variant == 1:
                    lines.append(
                        f"Policy Memo {code} ({sec}): Earlier draft tolerance of {round(lim + rng.uniform(1.8, 6.4), 2)} {u} was retired in review #{pg % 9 + 1}, "
                        f"confirming {obs} {u} steady baseline by {insp}. এই সিদ্ধান্ত পরবর্তী ত্রৈমাসিক অডিট পর্যন্ত কার্যকর থাকবে।"
                    )
                elif variant == 2:
                    lines.append(
                        f"Excursion Watch {code}: Transient excursion at {sec} reached {obs} {u} versus statutory threshold {lim} {u}; "
                        f"{insp} documented calibration stability prior to clearance. কারিগরি পরিদর্শনে বড় ধরনের বিচ্যুতি পাওয়া যায়নি।"
                    )
                elif variant == 3:
                    lines.append(
                        f"Commissioning Note {code}: Dual-sensor cross-check in {sec} confirmed {obs} {u} within cap {lim} {u}, "
                        f"countersigned by {insp} for quarterly audit traceability. অনুচ্ছেদ {code} অনুযায়ী ফিল্ড রেজিস্টারে সংশোধিত অনুমোদন যুক্ত হলো।"
                    )
                else:
                    lines.append(
                        f"Regulatory Addendum {code}: Compliance unit {insp} verified {sec} telemetry at {obs} {u} against target {lim} {u}; "
                        f"সর্বশেষ পরিপত্র অনুযায়ী সহনশীলতা সীমা পুনর্মূল্যায়ন করা হয়েছে।"
                    )
        elif mode == "table":
            lines.append("| Ref Code | Zone | Baseline | Measured | Unit | Compliance |")
            lines.append("| --- | --- | ---: | ---: | --- | --- |")
            for row in range(1, 7):
                sec = sectors[(pg + row) % len(sectors)]
                u = units[(pg * 3 + row) % len(units)]
                base_v = round(rng.uniform(14.0, 92.0), 2)
                meas_v = round(base_v * rng.uniform(0.84, 1.12), 2)
                comp = "PASS" if meas_v <= base_v else "WATCH"
                lines.append(f"| TBL-{pg:03d}-{row:02d} | {sec} | {base_v} | {meas_v} | {u} | {comp} (Batch #{(pg * 7 + row) % 97 + 1}) |")
        else:
            for row in range(1, 5):
                sec = sectors[(pg + row) % len(sectors)]
                unit = units[(pg * 3 + row) % len(units)]
                val = round(rng.uniform(12.5, 98.4), 2)
                lot = f"DISPATCH-{pg:03d}-{row:02d}-{rng.randint(10, 99)}"
                status = "NOMINAL" if (pg + row) % 5 != 0 else "REVIEW_FLAGGED"
                insp = inspectors[(pg + row) % len(inspectors)]
                lines.append(
                    f"Field Correspondence {lot} ({sec}): Inspector {insp} reviewed telemetry sample {val} {unit} "
                    f"during shift {(pg + row) % 3 + 1} with clearance status {status}. "
                    f"প্রতিবেদনটি আর্কাইভ রেজিস্টারে সংরক্ষিত আছে।"
                )
        if pg in facts_by_page:
            for fact_line in facts_by_page[pg]:
                lines.append(fact_line)
        pages.append("\n".join(lines))

    return unicodedata.normalize("NFC", "\n\n".join(pages) + "\n")


_DIVERSE_REPO_SPECS: list[tuple[str, str, str, str]] = [
    ("core", "tariff_schedule", "window_bounds", "Normalize bonded warehouse duty brackets"),
    ("core", "relay_trip_curve", "ema_step", "Smooth substation overcurrent relay sample"),
    ("core", "renal_dose_ceiling", "threshold_guard", "Validate eGFR-adjusted maintenance dose"),
    ("core", "ledger_posting_rule", "tier_lookup", "Classify double-entry settlement risk tier"),
    ("core", "dispatch_ramp_ctrl", "window_bounds", "Enforce microgrid MW ramp envelope"),
    ("core", "ttl_eviction_policy", "threshold_guard", "Validate cache entry TTL budget"),
    ("core", "wal_checkpoint_cursor", "ema_step", "Track smoothed WAL commit throughput"),
    ("core", "sliding_quota_window", "tier_lookup", "Evaluate burst quota utilization band"),
    ("adapters", "hs_manifest_weight", "window_bounds", "Bound normalized HS net cargo weight"),
    ("adapters", "breaker_debounce_sync", "ema_step", "Filter telemetry contact bounce interval"),
    ("adapters", "pkce_verifier_age", "threshold_guard", "Verify OAuth2 PKCE challenge age limit"),
    ("adapters", "webhook_skew_filter", "tier_lookup", "Categorize webhook timestamp skew severity"),
    ("adapters", "otdr_splice_attenuation", "window_bounds", "Bound fiber splice attenuation reading"),
    ("adapters", "vlan_hop_classifier", "tier_lookup", "Assign VLAN forwarding congestion grade"),
    ("adapters", "fx_settlement_delta", "ema_step", "Compute smoothed FX close discrepancy"),
    ("adapters", "edi_segment_validator", "threshold_guard", "Check fixed-width EDI segment length"),
    ("metrics", "audit_anomaly_index", "tier_lookup", "Score audit anomaly escalation tier"),
    ("metrics", "bess_thermal_drift", "ema_step", "Track BESS cell thermal drift EWMA"),
    ("metrics", "westgard_z_monitor", "threshold_guard", "Check Westgard 2s control rule violation"),
    ("metrics", "hardy_cross_residual", "window_bounds", "Bound pipe loop flow correction step"),
    ("metrics", "piezo_borehole_filter", "ema_step", "Smooth aquifer piezometer pressure trace"),
    ("metrics", "cold_chain_excursion", "threshold_guard", "Detect vaccine carrier cold-chain breach"),
    ("metrics", "berth_crane_load", "window_bounds", "Bound quay crane lift allocation"),
    ("metrics", "backoff_jitter_calc", "tier_lookup", "Resolve retry jitter tier from error count"),
    ("metrics", "sepsis_qsofa_eval", "threshold_guard", "Evaluate clinical qSOFA risk threshold"),
    ("metrics", "conflict_escalation_idx", "tier_lookup", "Classify workplace mediation urgency level"),
    ("core", "cleanroom_dp_sensor", "window_bounds", "Bound GMP cleanroom differential pressure"),
    ("adapters", "scada_poll_budget", "ema_step", "Smooth water SCADA polling latency"),
]


def _render_module_code(mod_name: str, pattern: str, doc: str, seed_val: int) -> tuple[str, str, str]:
    lo = 1.0 + (seed_val % 9)
    hi = 50.0 + (seed_val % 180)
    if pattern == "window_bounds":
        fn = f"fit_{mod_name}"
        src = (
            f'"""{doc}."""\n\n'
            f"def {fn}(reading: float, low: float = {lo}, high: float = {hi}) -> float:\n"
            f"    if high < low:\n"
            f"        raise ValueError('invalid bounds')\n"
            f"    return round(min(max(low, float(reading)), high), 4)\n"
        )
        t_src = (
            f"import unittest\nfrom src import {mod_name} if False else None\n"
        )
        return fn, src, t_src
    if pattern == "ema_step":
        fn = f"smooth_{mod_name}"
        alpha = round(0.15 + (seed_val % 5) * 0.1, 2)
        src = (
            f'"""{doc}."""\n\n'
            f"def {fn}(prev_val: float, current_val: float, alpha: float = {alpha}) -> float:\n"
            f"    w = min(max(0.0, alpha), 1.0)\n"
            f"    return round(w * float(current_val) + (1.0 - w) * float(prev_val), 4)\n"
        )
        return fn, src, ""
    if pattern == "threshold_guard":
        fn = f"is_{mod_name}_ok"
        limit = round(20.0 + (seed_val % 65), 1)
        src = (
            f'"""{doc}."""\n\n'
            f"def {fn}(observed: float, max_allowed: float = {limit}) -> bool:\n"
            f"    return 0.0 <= float(observed) <= float(max_allowed)\n"
        )
        return fn, src, ""
    fn = f"grade_{mod_name}"
    mid = round(35.0 + (seed_val % 30), 1)
    src = (
        f'"""{doc}."""\n\n'
        f"def {fn}(score: float, cutoff: float = {mid}) -> str:\n"
        f"    val = float(score)\n"
        f"    if val >= cutoff:\n"
        f"        return 'CRITICAL'\n"
        f"    if val >= cutoff * 0.6:\n"
        f"        return 'ELEVATED'\n"
        f"    return 'NORMAL'\n"
    )
    return fn, src, ""


def scaffold_distractor_repo_files(num_modules: int = 18, *, seed: int = 202612) -> dict[str, str]:
    """Generate realistic multi-pattern domain modules, configs, and unit tests (20-50 files)."""
    rng = random.Random(seed)
    pool = list(_DIVERSE_REPO_SPECS)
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
            pkg, mod_name, pattern, doc = pool[idx]
        else:
            pkg = ["core", "adapters", "metrics"][idx % 3]
            pattern = ["window_bounds", "ema_step", "threshold_guard", "tier_lookup"][idx % 4]
            mod_name, doc = f"domain_signal_{idx}", "Evaluate bounded domain telemetry metric"
        fn_name, src, _ = _render_module_code(mod_name, pattern, doc, seed + idx * 17)
        files[f"src/{pkg}/{mod_name}.py"] = src
        if (idx + 1) % 3 == 0:
            if pattern == "window_bounds":
                assert_block = f"        self.assertGreaterEqual({fn_name}(-50.0), 0.0)\n"
            elif pattern == "ema_step":
                assert_block = f"        self.assertAlmostEqual({fn_name}(10.0, 20.0, 0.5), 15.0)\n"
            elif pattern == "threshold_guard":
                assert_block = f"        self.assertTrue({fn_name}(5.0))\n"
            else:
                assert_block = f"        self.assertEqual({fn_name}(0.0), 'NORMAL')\n"
            files[f"tests/test_{mod_name}.py"] = (
                "import unittest\n"
                f"from src.{pkg}.{mod_name} import {fn_name}\n\n\n"
                f"class Test_{mod_name}(unittest.TestCase):\n"
                f"    def test_behavior(self):\n"
                f"{assert_block}\n\n"
                "if __name__ == '__main__':\n"
                "    unittest.main()\n"
            )
    return files
