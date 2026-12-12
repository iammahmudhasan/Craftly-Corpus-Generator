"""Dynamic variable-shape batch planner, open-license seed validator, and entropy scorer."""
from __future__ import annotations

from collections import Counter
import datetime
import json
import math
from pathlib import Path
import random
import re
import secrets
import unicodedata

OPEN_LICENCES = frozenset({
    "mit",
    "apache-2.0",
    "bsd-2-clause",
    "bsd-3-clause",
    "isc",
    "mpl-2.0",
    "cc0-1.0",
    "cc-by-4.0",
    "cc-by-sa-4.0",
    "odc-by-1.0",
    "gov-open-data",
    "public-domain",
})

_BENCHMARK_RE = re.compile(r"\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b", re.I)

_BASE_WEIGHTS = {
    "conversation.multiturn": 0.18,
    "tools.chain": 0.18,
    "research.web": 0.08,
    "discovery.search": 0.05,
    "safety.injection": 0.04,
    "abstain": 0.04,
    "code.write": 0.10,
    "code.debug": 0.10,
    "reasoning.math": 0.04,
    "documents.read": 0.08,
    "documents.create": 0.05,
    "output.structured": 0.06,
}

OPEN_LICENSE_SOURCES = [
    {"topic": "Gov Open Data Climate & Tariff Register", "url": "https://data.gov/open-data-policy", "licence": "gov-open-data"},
    {"topic": "Municipal Health & Surveillance Gazette", "url": "https://healthdata.gov/open-data", "licence": "gov-open-data"},
    {"topic": "Bangladesh Open Government Data Portal", "url": "https://data.gov.bd/", "licence": "gov-open-data"},
    {"topic": "US Census Bureau Open Data API & Tables", "url": "https://www.census.gov/data/developers/data-sets.html", "licence": "gov-open-data"},
    {"topic": "US EPA Envirofacts Open Water & Emissions", "url": "https://www.epa.gov/enviro/envirofacts-data-service-api", "licence": "gov-open-data"},
    {"topic": "USGS Water Resources Real-Time Open Data", "url": "https://waterservices.usgs.gov/", "licence": "gov-open-data"},
    {"topic": "openFDA Drug Adverse Events & Labels API", "url": "https://open.fda.gov/apis/", "licence": "gov-open-data"},
    {"topic": "Wikimedia Hydrology CC0 Dataset", "url": "https://commons.wikimedia.org/wiki/Main_Page", "licence": "cc0-1.0"},
    {"topic": "NIH ClinicalTables Medical Terminology CC0", "url": "https://clinicaltables.nlm.nih.gov/", "licence": "cc0-1.0"},
    {"topic": "Wikidata Open Knowledge Graph Entities", "url": "https://www.wikidata.org/wiki/Wikidata:Data_access", "licence": "cc0-1.0"},
    {"topic": "NASA Open Data Portal Telemetry Catalog", "url": "https://data.nasa.gov/", "licence": "cc0-1.0"},
    {"topic": "O*NET Behavioral Skills Open Dataset", "url": "https://www.onetcenter.org/database.html", "licence": "cc-by-4.0"},
    {"topic": "WHO Global Health Observatory Open Data", "url": "https://www.who.int/data/gho", "licence": "cc-by-4.0"},
    {"topic": "Node.js Built-in Test Runner Docs", "url": "https://nodejs.org/api/test.html", "licence": "mit"},
    {"topic": "Node.js File System Promises API", "url": "https://nodejs.org/api/fs.html", "licence": "mit"},
    {"topic": "Python 3.12 stdlib statistics docs", "url": "https://docs.python.org/3/library/statistics.html", "licence": "psf-2.0"},
    {"topic": "Python 3.12 stdlib decimal exact arithmetic", "url": "https://docs.python.org/3/library/decimal.html", "licence": "psf-2.0"},
    {"topic": "Python 3.12 stdlib csv RFC 4180 module", "url": "https://docs.python.org/3/library/csv.html", "licence": "psf-2.0"},
    {"topic": "Python 3.12 stdlib ipaddress CIDR networking", "url": "https://docs.python.org/3/library/ipaddress.html", "licence": "psf-2.0"},
    {"topic": "Python 3.12 stdlib sqlite3 docs", "url": "https://docs.python.org/3/library/sqlite3.html", "licence": "psf-2.0"},
    {"topic": "IETF RFC 9110 HTTP Semantics", "url": "https://www.rfc-editor.org/rfc/rfc9110", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 8259 JSON Data Interchange", "url": "https://www.rfc-editor.org/rfc/rfc8259", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 6902 JSON Patch", "url": "https://www.rfc-editor.org/rfc/rfc6902", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 3339 Date and Time on the Internet", "url": "https://www.rfc-editor.org/rfc/rfc3339", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 9457 Problem Details JSON", "url": "https://www.rfc-editor.org/rfc/rfc9457", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 6749 OAuth 2.0", "url": "https://www.rfc-editor.org/rfc/rfc6749", "licence": "cc-by-4.0"},
    {"topic": "Unicode UAX #15 Normalization Forms", "url": "https://www.unicode.org/reports/tr15/", "licence": "cc-by-4.0"},
    {"topic": "W3C WCAG 2.2 Contrast & Aria Rules", "url": "https://www.w3.org/TR/WCAG22/", "licence": "cc-by-4.0"},
]

_ARCHETYPE_POOL = [
    "balanced_frontier",
    "engineering_repo_heavy",
    "engineering_repo_heavy",
    "long_doc_research_heavy",
    "bangla_multiturn_heavy",
    "structured_math_heavy",
    "medical_clinical_research",
    "psychology_behavior_multiturn",
    "psychology_behavior_multiturn",
]

_ARCHETYPE_MULTIPLIERS = {
    "balanced_frontier": {},
    "engineering_repo_heavy": {"code.debug": 2.4, "code.write": 2.1, "tools.chain": 1.3, "discovery.search": 1.5},
    "long_doc_research_heavy": {"documents.read": 2.3, "documents.create": 1.8, "research.web": 1.8, "abstain": 1.4},
    "bangla_multiturn_heavy": {"conversation.multiturn": 2.1, "safety.injection": 1.6, "tools.chain": 1.3},
    "structured_math_heavy": {"output.structured": 2.0, "reasoning.math": 2.0, "discovery.search": 1.7},
    "medical_clinical_research": {"research.web": 1.9, "documents.read": 1.8, "abstain": 1.8, "tools.chain": 1.4, "reasoning.math": 1.3},
    "psychology_behavior_multiturn": {"conversation.multiturn": 2.2, "safety.injection": 1.6, "abstain": 1.6, "research.web": 1.4, "output.structured": 1.2},
}

_SYSTEM_VARIANTS = [
    "evidence_first_auditor",
    "concise_shell_engineer",
    "bilingual_field_specialist",
    "strict_schema_verifier",
    "skeptical_source_reconciler",
    "empathetic_evidence_grounded_advisor",
    "clinical_guideline_triage_verifier",
]

_USER_VOICE_STYLES = [
    "terse_mobile_voice_note",
    "banglish_colloquial_slack",
    "incomplete_ambiguous_request",
    "partial_error_paste_with_typos",
    "formal_audit_memo",
]


def plan_dynamic_r12_batch(seed: int | None = None) -> dict:
    """Sample a variable-size (12-34 cases) dynamic r12.1 batch plan without rigid per-zip quotas."""
    tag = f"{seed & 0xFFFFFFFF:08x}" if seed is not None else secrets.token_hex(4)
    rng = random.Random(int(tag, 16))

    archetype = rng.choice(_ARCHETYPE_POOL)
    case_count = rng.randint(12, 34)
    batch_mode = "long_doc_50plus_pages" if (archetype == "long_doc_research_heavy" or rng.random() < 0.45) else "dynamic_variable_mix"
    repo_scale_mode = "multi_module_20plus_files" if (archetype == "engineering_repo_heavy" or rng.random() < 0.50) else "focused_modules"
    repo_stack_mode = "node_js_and_git" if rng.random() < 0.30 else "python_multi_module"
    long_doc_layout = rng.choice(["ops_handbook", "regulatory_gazette", "clinical_protocol", "customs_finance_schedule"])
    long_doc_page_target = rng.choice(["80-120", "120-180", "180-280"]) if batch_mode == "long_doc_50plus_pages" else None

    mult = _ARCHETYPE_MULTIPLIERS[archetype]
    task_names = list(_BASE_WEIGHTS)
    weights = [_BASE_WEIGHTS[t] * mult.get(t, 1.0) for t in task_names]
    sampled_tasks = rng.choices(task_names, weights=weights, k=case_count)

    # Bias natural Bangla/Banglish >= 40% globally while varying ratio per zip
    bn_prob = rng.uniform(0.40, 0.58)
    mixed_prob = rng.uniform(0.05, 0.14)

    plan = []
    for idx, task in enumerate(sampled_tasks, start=1):
        if task == "discovery.search":
            diff = 5
        elif task == "code.debug":
            diff = rng.choices([4, 5], weights=[0.65, 0.35])[0]
        elif task in ("code.write", "reasoning.math"):
            diff = rng.choices([3, 4, 5], weights=[0.4, 0.45, 0.15])[0]
        else:
            diff = rng.choices([1, 2, 3, 4, 5], weights=[0.10, 0.25, 0.35, 0.20, 0.10])[0]

        r_lang = rng.random()
        lang = "bn" if r_lang < bn_prob else ("mixed" if r_lang < bn_prob + mixed_prob else "en")
        plan.append({
            "slot": idx,
            "task": task,
            "difficulty": diff,
            "language": lang,
            "system_style": rng.choice(_SYSTEM_VARIANTS),
            "user_voice": rng.choice(_USER_VOICE_STYLES),
        })

    return {
        "batch_id": f"r12-{datetime.date.today():%Y%m%d}-{tag}",
        "case_prefix": f"r{tag[:5]}",
        "archetype": archetype,
        "case_count": case_count,
        "batch_mode": batch_mode,
        "long_doc_layout": long_doc_layout,
        "long_doc_page_target": long_doc_page_target,
        "repo_scale_mode": repo_scale_mode,
        "repo_stack_mode": repo_stack_mode,
        "open_license_seed_target": rng.randint(2, max(2, case_count // 5)),
        "open_license_focus": rng.choice(OPEN_LICENSE_SOURCES),
        "open_license_rotation": rng.sample(OPEN_LICENSE_SOURCES, 3),
        "messy_colloquial_target": rng.randint(2, max(2, case_count // 4)),
        "shuffled_case_plan": plan,
    }


def normalize_open_seed_record(raw: dict) -> dict:
    """Validate and NFC-normalize an external open-license seed item for r12.1 exhibit grounding."""
    licence = str(raw.get("licence") or "").strip()
    if licence.lower() not in OPEN_LICENCES:
        raise ValueError(f"Unsupported or non-open licence for real seed: {licence!r}")
    source_url = str(raw.get("source_url") or "").strip()
    retrieved_at = str(raw.get("retrieved_at") or "").strip()
    text = unicodedata.normalize("NFC", str(raw.get("text") or "").replace("\r\n", "\n"))
    if not source_url or not retrieved_at or not text.strip():
        raise ValueError("Open seed record requires non-empty source_url, retrieved_at, and text")
    if _BENCHMARK_RE.search(source_url) or _BENCHMARK_RE.search(text):
        raise ValueError("Benchmark dataset content is forbidden as seed data")
    return {
        "source_url": source_url,
        "retrieved_at": retrieved_at,
        "licence": licence,
        "invented": False,
        "text": text,
    }


def shannon_entropy(counts: Counter | dict) -> float:
    """Compute normalized Shannon entropy in bits across non-zero bucket counts."""
    total = sum(counts.values())
    if total <= 0:
        return 0.0
    return round(-sum((c / total) * math.log2(c / total) for c in counts.values() if c > 0), 3)
