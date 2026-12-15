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

    places = [
        "North", "South", "East", "West", "Upper", "Lower", "Central", "Coastal", "Delta", "Estuary",
        "Highland", "Midland", "Outer", "Inner", "Harbor", "Quay", "Canal", "Weir", "Sluice", "Bund",
        "Sylhet", "Khulna", "Rajshahi", "Dhaka", "Chattogram", "Barishal", "Rangpur", "Mymensingh",
        "Gazipur", "Pabna", "Bogura", "Cumilla", "Faridpur", "Jessore", "Dinajpur", "Tangail",
    ]
    assets = [
        "Feeder", "Substation", "Intake", "Clarifier", "Digester", "Boiler", "Kiln", "Silo", "Berth",
        "Relay", "Manifold", "Header", "Condenser", "Blower", "Evaporator", "Scrubber", "Switchgear",
        "Pump", "Turbine", "Feederline", "Pier", "Valve", "Collector", "Basin", "Borehole", "Channel",
    ]
    attrs = [
        "thermal", "hydraulic", "acoustic", "dielectric", "harmonic", "barometric", "salinity", "turbidity",
        "pneumatic", "capillary", "cathodic", "voltaic", "gravimetric", "kinetic", "thermal-drift", "axial",
        "torsional", "diffusive", "osmotic", "galvanic", "magnetic", "seepage", "scour", "ambient",
    ]
    metrics = [
        "clearance", "headloss", "slippage", "backscatter", "attenuation", "ripple", "setpoint", "lag",
        "residual", "drawdown", "cavitation", "flux", "gradient", "throughput", "density", "retention",
        "purity", "humidity", "viscosity", "compaction", "deflection", "bias", "torque", "impedance",
    ]
    verbs = [
        "calibrated", "indexed", "quarantined", "benchmarked", "audited", "verified", "reconciled",
        "isolated", "sequenced", "consolidated", "measured", "inspected", "derated", "certified",
        "stabilized", "crosschecked", "rerouted", "trimmed", "normalized", "sampled", "adjusted",
        "overhauled", "balanced", "purged", "tightened", "shielded", "logged", "tested", "compared",
    ]
    tools = [
        "Vernier gauge", "Doppler probe", "IR camera", "titration kit", "manometer", "pyranometer",
        "flowmeter", "conductivity pen", "OTDR trace", "clamp meter", "refractometer", "hygrometer",
        "vibrometer", "nephelometer", "anemometer", "strain bridge", "chronograph", "chromatograph",
    ]
    causes = [
        "monsoon silt", "tidal surge", "salt spray", "load transfer", "valve chatter", "dew buildup",
        "silt eddy", "wind shear", "harmonic hum", "thermal soak", "grid sag", "seal fatigue",
        "pump airlock", "backwash lag", "filter cake", "peat heave", "drift error", "scale crust",
    ]
    fixes = [
        "swapped gaskets", "flushed headers", "tuned PID gain", "vented lines", "replaced brushes",
        "cleaned lenses", "split composites", "relayed feeders", "torqued bolts", "primed casings",
        "drained sumps", "reset relays", "rewired shields", "leveled rails", "dosed alum", "purged traps",
    ]
    surnames = [
        "Rahman", "Karim", "Hossain", "Ahmed", "Sultana", "Chowdhury", "Miah", "Uddin", "Begum", "Akter",
        "Biswas", "Talukder", "Bhuiyan", "Sarker", "Sikder", "Howlader", "Patwary", "Majumder", "Barua",
        "Das", "Sen", "Chakma", "Nandi", "Kundu", "Halder", "Mondal", "Saha", "Deb", "Paul", "Gazi",
        "Tarafdar", "Fakir", "Mollah", "Sheikh", "Kazi", "Khanom", "Alam", "Bashar", "Kabir", "Nahar",
    ]
    bn_a = ["নিরীক্ষায়", "পরিদর্শনে", "পর্যালোচনায়", "নমুনা যাচাইয়ে", "মাঠ প্রতিবেদনে", "কারিগরি পরীক্ষায়", "লগ বিশ্লেষণে", "প্রকৌশল পর্যবেক্ষণে"]
    bn_b = ["মানদণ্ড মিলেছে", "সীমা হালনাগাদ হলো", "বিচ্যুতি ধরা পড়েছে", "খসড়া বাতিল হলো", "সনদ নবায়ন হয়েছে", "সতর্কতা জারি হয়েছে", "ক্রমাঙ্কন সম্পন্ন হয়েছে"]
    roles = ["Engr", "Insp", "Audit", "Lead", "Tech", "Coord", "Chief", "Supv"]
    units = ["kW", "L/min", "mg/L", "kPa", "ms", "ppm", "degC", "m3/h", "NTU", "Hz", "ohm", "bar", "mV", "uS/cm"]

    def _bn_note(r: random.Random, lo_v: float, hi_v: float, u: str) -> str:
        m = r.choice(["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর"])
        return f"{r.choice(bn_a)} ({r.randint(1,28)} {m}) {lo_v}-{hi_v} {u} পর্যায়ে {r.choice(bn_b)}।"

    for pg in range(2, total_pages + 1):
        ch_name = next((c[0] for c in chapters if c[1] <= pg <= c[2]), "Field Records & Verification Appendix")
        lines = [f"[Page {pg}] {title} — {ch_name} (§{pg // 5 + 1}.{pg % 5 + 1})"]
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
                site = f"{rng.choice(places)}-{rng.choice(assets)}-{rng.randint(1, 19)}"
                site2 = f"{rng.choice(places)}-{rng.choice(assets)}-{rng.randint(2, 24)}"
                phen = f"{rng.choice(attrs)} {rng.choice(metrics)}"
                phen2 = f"{rng.choice(attrs)} {rng.choice(metrics)}"
                verb = rng.choice(verbs)
                tool = rng.choice(tools)
                cause = rng.choice(causes)
                fix = rng.choice(fixes)
                u = rng.choice(units)
                lim = round(rng.uniform(14.2, 412.8), 2)
                obs = round(lim * rng.uniform(0.51, 1.19), 2)
                prev = round(lim * rng.uniform(0.83, 1.24), 2)
                pct = round(rng.uniform(0.4, 9.8), 1)
                code = f"CL-{pg:03d}.{para_i}"
                person = f"{rng.choice(roles)} {rng.choice(surnames)}"
                mon = rng.choice(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])
                day = rng.randint(1, 28)
                tag = hashlib.md5(f"{seed}:{pg}:{para_i}:{rng.randint(1, 99999)}".encode()).hexdigest()[:7].upper()
                if pg == 2 and para_i == 1:
                    lines.append(
                        f"Clause {code} (Operational Directive): At {site}, {phen} ceiling stays {lim} {u}; "
                        f"{person} {verb} {obs} {u} via {tool} ({mon} {day}, {tag}) after {cause}; crew {fix} ({pct}% gain)."
                    )
                elif pg == 2 and para_i == 2:
                    lines.append(
                        f"Policy Memo {code} ({site}): Memo {tag} retired {prev} {u} for {lim} {u}; "
                        f"{person} {verb} {phen} via {tool} ({obs} {u}) post {cause}."
                    )
                elif pg == 2 and para_i == 3:
                    lines.append(
                        f"Excursion Watch {code}: Pulse at {site} ({phen}) hit {obs} {u} vs {lim} {u} "
                        f"on {mon} {day}; {fix} resolved {cause} within {pct}h."
                    )
                else:
                    frame = (pg * 5 + para_i + rng.randint(0, 8)) % 6
                    if frame == 0:
                        lines.append(
                            f"§{code} #{tag} ({mon} {day}) {site}: {person} {verb} {phen} using {tool}; "
                            f"{obs} {u} vs {lim} {u} limit after {cause}, {fix} dropped error {pct}%."
                        )
                    elif frame == 1:
                        lines.append(
                            f"Docket {tag} [{site} -> {site2}]: {prev} {u} shifted to {lim} {u}; {tool} logged {obs} {u} on {phen} "
                            f"while {cause} lingered; {person} {fix}. {_bn_note(rng, obs, lim, u)}"
                        )
                    elif frame == 2:
                        lines.append(
                            f"Notice {code}/{tag}: On {mon} {day}, {site} {phen} touched {obs} {u} (cap {lim} {u}, -{pct}% margin); "
                            f"inspected {phen2} via {tool} after {cause} then {fix}."
                        )
                    elif frame == 3:
                        lines.append(
                            f"Test {tag} at {site} ({code}): {person} checked {phen} with {tool}, finding {obs} {u} (old {prev} {u}, "
                            f"new {lim} {u}); {fix} fixed {cause}. {_bn_note(rng, prev, obs, u)}"
                        )
                    elif frame == 4:
                        alt = round(obs * rng.uniform(0.72, 1.27), 2)
                        lines.append(
                            f"Split {code} ({mon} {day}): {site} read {obs} {u} on {phen} while {site2} gave {alt} {u} on {phen2}; "
                            f"{person} {verb} both via {tool} after {cause} ({pct}% delta)."
                        )
                    else:
                        lines.append(
                            f"Minute {tag} [{code}]: Reviewing {site} {phen} ({lim} {u} cap, {obs} {u} by {tool}), "
                            f"{person} replaced {prev} {u} rule following {cause}, {fix} (+{pct}% uptime)."
                        )
        elif mode == "table":
            lines.append("| Ref Code | Zone | Discipline | Baseline | Measured | Unit | Compliance |")
            lines.append("| --- | --- | --- | ---: | ---: | --- | --- |")
            for row in range(1, 7):
                site = f"{rng.choice(places)}-{rng.choice(assets)}"
                disc = f"{rng.choice(attrs).title()} {rng.choice(metrics).title()}"
                u = rng.choice(units)
                base_v = round(rng.uniform(14.0, 292.0), 2)
                meas_v = round(base_v * rng.uniform(0.81, 1.16), 2)
                comp = "PASS" if meas_v <= base_v else "WATCH"
                tag = hashlib.md5(f"tbl:{seed}:{pg}:{row}:{meas_v}".encode()).hexdigest()[:5].upper()
                lines.append(f"| TBL-{pg:03d}-{row:02d} | {site} | {disc} | {base_v} | {meas_v} | {u} | {comp}-{tag} |")
        else:
            for row in range(1, 5):
                site = f"{rng.choice(places)}-{rng.choice(assets)}"
                phen = f"{rng.choice(attrs)} {rng.choice(metrics)}"
                u = rng.choice(units)
                val = round(rng.uniform(12.5, 398.4), 2)
                lot = f"DISP-{pg:03d}-{row:02d}-{rng.randint(100, 999)}"
                status = "NOMINAL" if (pg + row) % 5 != 0 else "FLAGGED"
                person = f"{rng.choice(roles)} {rng.choice(surnames)}"
                lines.append(
                    f"Field Correspondence {lot} ({site}, {phen}): {person} logged {val} {u} [{status}] via {rng.choice(tools)} "
                    f"({rng.choice(causes)} -> {rng.choice(fixes)})."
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
