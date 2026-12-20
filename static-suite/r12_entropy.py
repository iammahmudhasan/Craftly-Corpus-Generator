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
    "conversation.multiturn": 0.24,
    "tools.chain": 0.13,
    "reasoning.math": 0.16,
    "discovery.search": 0.16,
    "research.web": 0.06,
    "documents.read": 0.06,
    "documents.create": 0.07,
    "output.structured": 0.03,
    "safety.injection": 0.03,
    "abstain": 0.04,
    "code.write": 0.01,
    "code.debug": 0.01,
}

OPEN_LICENSE_SOURCES = [
    {"topic": "Gov Open Data Climate & Tariff Register", "url": "https://data.gov/open-data-policy", "licence": "gov-open-data"},
    {"topic": "Municipal Health & Surveillance Gazette", "url": "https://healthdata.gov/open-data", "licence": "gov-open-data"},
    {"topic": "Bangladesh Bureau of Statistics Open Tables", "url": "https://bbs.gov.bd/site/page/47856ad0-7e1c-4aab-bd78-892733bc06eb/-", "licence": "gov-open-data"},
    {"topic": "Wikimedia Hydrology & Agriculture CC0 Dataset", "url": "https://commons.wikimedia.org/wiki/Main_Page", "licence": "cc0-1.0"},
    {"topic": "Dryad Open Ecological Benchmark Series", "url": "https://datadryad.org/stash", "licence": "cc0-1.0"},
    {"topic": "WHO Global Health Observatory Open Indicators", "url": "https://www.who.int/data/gho", "licence": "cc-by-4.0"},
    {"topic": "PubMed Central Open Access Clinical Subset", "url": "https://pmc.ncbi.nlm.nih.gov/tools/openftlist/", "licence": "cc-by-4.0"},
    {"topic": "O*NET Behavioral Skills Open Dataset", "url": "https://www.onetcenter.org/database.html", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 8259 JSON Data Interchange Format", "url": "https://www.rfc-editor.org/rfc/rfc8259", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 3339 Date & Time on the Internet", "url": "https://www.rfc-editor.org/rfc/rfc3339", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 9110 HTTP Semantics", "url": "https://www.rfc-editor.org/rfc/rfc9110", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 9111 HTTP Caching", "url": "https://www.rfc-editor.org/rfc/rfc9111", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 9457 Problem Details JSON", "url": "https://www.rfc-editor.org/rfc/rfc9457", "licence": "cc-by-4.0"},
    {"topic": "IETF RFC 6749 OAuth 2.0", "url": "https://www.rfc-editor.org/rfc/rfc6749", "licence": "cc-by-4.0"},
    {"topic": "Python 3.12 stdlib decimal & statistics docs", "url": "https://docs.python.org/3/library/decimal.html", "licence": "psf-2.0"},
    {"topic": "Python 3.12 stdlib csv & json parsing docs", "url": "https://docs.python.org/3/library/csv.html", "licence": "psf-2.0"},
    {"topic": "Python 3.12 stdlib sqlite3 / ssl docs", "url": "https://docs.python.org/3/library/sqlite3.html", "licence": "psf-2.0"},
    {"topic": "MDN Web APIs & Structured JSON Docs", "url": "https://developer.mozilla.org/en-US/docs/Web/API", "licence": "cc-by-sa-4.0"},
    {"topic": "Node.js Built-in Test Runner Docs", "url": "https://nodejs.org/api/test.html", "licence": "MIT"},
    {"topic": "Unicode UAX #15 Normalization Forms", "url": "https://www.unicode.org/reports/tr15/", "licence": "cc-by-4.0"},
    {"topic": "W3C WCAG 2.2 Contrast & Aria Rules", "url": "https://www.w3.org/TR/WCAG22/", "licence": "cc-by-4.0"},
]

_ARCHETYPE_POOL = [
    "balanced_frontier",
    "python_math_data_analysis",
    "research_math_explanation_combo",
    "long_doc_research_heavy",
    "bangla_multiturn_heavy",
    "discovery_combinatorics_heavy",
    "medical_clinical_research",
    "psychology_behavior_multiturn",
    "presentations_and_explanations",
]

_ARCHETYPE_MULTIPLIERS = {
    "balanced_frontier": {},
    "python_math_data_analysis": {"reasoning.math": 2.1, "discovery.search": 1.6, "tools.chain": 1.4},
    "research_math_explanation_combo": {"research.web": 1.8, "reasoning.math": 1.8, "documents.create": 1.7, "documents.read": 1.5},
    "long_doc_research_heavy": {"documents.read": 2.0, "documents.create": 1.7, "research.web": 1.7, "abstain": 1.4},
    "bangla_multiturn_heavy": {"conversation.multiturn": 2.0, "safety.injection": 1.5, "tools.chain": 1.3, "documents.create": 1.4},
    "discovery_combinatorics_heavy": {"discovery.search": 2.2, "reasoning.math": 2.0, "output.structured": 1.5},
    "medical_clinical_research": {"research.web": 1.8, "documents.read": 1.7, "abstain": 1.7, "tools.chain": 1.4, "reasoning.math": 1.5},
    "psychology_behavior_multiturn": {"conversation.multiturn": 2.0, "safety.injection": 1.6, "abstain": 1.5, "documents.create": 1.5},
    "presentations_and_explanations": {"documents.create": 2.3, "documents.read": 1.6, "reasoning.math": 1.5, "conversation.multiturn": 1.4},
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


def _default_skill_for_slot(task: str, rng: random.Random) -> tuple[str, str]:
    if task == "documents.create":
        return rng.choices(
            [("presentation", "create_presentation"), ("explanation", "explain_stepwise"), ("report", "create_report")],
            weights=[0.35, 0.35, 0.30],
        )[0]
    if task == "reasoning.math":
        return rng.choices([("math_python", "python.compute"), ("explanation", "explain_stepwise")], weights=[0.80, 0.20])[0]
    if task == "discovery.search":
        return "discovery", "python.compute"
    if task in ("code.write", "code.debug"):
        return "coding_assist", "python.compute"
    if task == "research.web":
        return "research", "fetch_and_cite"
    if task == "tools.chain":
        return "tools_chain", "fetch_and_cite"
    if task == "output.structured":
        return "structured_output", "fetch_and_cite"
    if task == "abstain":
        return "abstain", "abstain"
    if task == "safety.injection":
        return "safety_injection", "fetch_and_cite"
    if task == "conversation.multiturn":
        return rng.choices([("multiturn", "clarify_first"), ("explanation", "explain_stepwise")], weights=[0.75, 0.25])[0]
    return rng.choices([("research", "fetch_and_cite"), ("report", "create_report")], weights=[0.75, 0.25])[0]


def plan_dynamic_r12_batch(seed: int | None = None, *, split: str = "train") -> dict:
    """Sample a variable-size (12-34 cases) dynamic r12.1 batch plan with <=10% coding and >=15% math & discovery."""
    tag = f"{seed & 0xFFFFFFFF:08x}" if seed is not None else secrets.token_hex(4)
    rng = random.Random(int(tag, 16))
    clean_split = split if split in ("evaluation", "sealed") else "train"

    archetype = rng.choice(_ARCHETYPE_POOL)
    case_count = rng.randint(14, 32)
    batch_mode = "long_doc_50plus_pages" if (archetype == "long_doc_research_heavy" or rng.random() < 0.45) else "dynamic_variable_mix"
    repo_scale_mode = "multi_module_20plus_files" if (archetype == "python_math_data_analysis" and rng.random() < 0.35) else "focused_modules"
    long_doc_page_target = rng.choice(["80-120", "120-180", "180-280"]) if batch_mode == "long_doc_50plus_pages" else None

    mult = _ARCHETYPE_MULTIPLIERS[archetype]
    task_names = list(_BASE_WEIGHTS)
    weights = [_BASE_WEIGHTS[t] * mult.get(t, 1.0) for t in task_names]
    sampled_tasks = rng.choices(task_names, weights=weights, k=case_count)

    # Cap coding slots at <=10% and enforce >=15% reasoning.math, >=15% discovery.search, >=2 doc.create
    max_coding = max(1, case_count // 10)
    coding_idxs = [i for i, t in enumerate(sampled_tasks) if t in ("code.write", "code.debug")]
    for extra_idx in coding_idxs[max_coding:]:
        sampled_tasks[extra_idx] = rng.choice(["reasoning.math", "discovery.search", "documents.create"])

    def _top_up_task(target_task: str, min_needed: int) -> None:
        protected = {"reasoning.math", "discovery.search", "conversation.multiturn", "abstain"}
        while sampled_tasks.count(target_task) < min_needed:
            counts = Counter(sampled_tasks)
            candidates = [
                i for i, t in enumerate(sampled_tasks)
                if t != target_task and t not in protected
                and not (t == "documents.create" and counts["documents.create"] <= 2)
            ]
            if not candidates:
                candidates = [
                    i for i, t in enumerate(sampled_tasks)
                    if t != target_task and t not in ("reasoning.math", "discovery.search")
                    and not (t == "documents.create" and counts["documents.create"] <= 2)
                ]
            if not candidates:
                break
            candidates.sort(key=lambda idx: counts[sampled_tasks[idx]], reverse=True)
            sampled_tasks[candidates[0]] = target_task

    min_math_disc = math.ceil(case_count * 0.15) if case_count >= 10 else 1
    min_multiturn = math.ceil(case_count * 0.32) if case_count >= 14 else 1
    min_abstain = max(1, int(case_count * 0.08 + 0.5)) if case_count >= 14 else 1
    _top_up_task("documents.create", 2 if case_count >= 6 else 1)
    _top_up_task("reasoning.math", min_math_disc)
    _top_up_task("discovery.search", min_math_disc)
    _top_up_task("conversation.multiturn", min_multiturn)
    _top_up_task("abstain", min_abstain)

    # Bias natural Bangla >= 50% (closing R12.3 35% floor) while keeping ~8-12% mixed
    bn_prob = rng.uniform(0.50, 0.62)
    mixed_prob = rng.uniform(0.08, 0.12)

    plan = []
    seen_doc_create = 0
    seen_clarify = 0
    min_clarify = max(1, int(case_count * 0.08 + 0.5))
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
        if task == "documents.create":
            seen_doc_create += 1
            if seen_doc_create == 1:
                skill, approach = ("presentation", "create_presentation")
            elif seen_doc_create == 2:
                skill, approach = ("explanation", "explain_stepwise")
            else:
                skill, approach = rng.choice([
                    ("report", "create_report"),
                    ("presentation", "create_presentation"),
                    ("explanation", "explain_stepwise"),
                ])
        elif task == "conversation.multiturn" and seen_clarify < min_clarify:
            skill, approach = ("multiturn", "clarify_first")
            seen_clarify += 1
        else:
            skill, approach = _default_skill_for_slot(task, rng)
            if approach == "clarify_first":
                seen_clarify += 1
        fam_bucket = ((idx - 1) // 3) + 1
        plan.append({
            "slot": idx,
            "task": task,
            "skill": skill,
            "approach": approach,
            "min_user_turns": (
                3
                if (task == "conversation.multiturn" or approach == "clarify_first")
                else (2 if task in ("abstain", "safety.injection") else 1)
            ),
            "split": clean_split,
            "family_id": f"fam-{tag[:6]}-g{fam_bucket:02d}",
            "template_id": f"tpl-{skill}-v2-{(idx % 5) + 1}",
            "difficulty": diff,
            "language": lang,
            "system_style": rng.choice(_SYSTEM_VARIANTS),
            "user_voice": rng.choice(_USER_VOICE_STYLES),
        })

    return {
        "batch_id": f"r12-{datetime.date.today():%Y%m%d}-{tag}",
        "case_prefix": f"r{tag[:5]}",
        "archetype": archetype,
        "split": clean_split,
        "case_count": case_count,
        "batch_mode": batch_mode,
        "long_doc_page_target": long_doc_page_target,
        "repo_scale_mode": repo_scale_mode,
        "open_license_seed_target": rng.randint(2, max(2, case_count // 5)),
        "open_license_focus": rng.choice(OPEN_LICENSE_SOURCES),
        "library_target_cases": max(2, round(case_count * 0.20)),
        "library_doc_target": rng.randint(50, 5000),
        "long_output_target_cases": max(1, round(case_count * 0.10)),
        "long_conversation_target_cases": max(1, round(case_count * 0.05)),
        "long_tool_chain_target_cases": max(1, round(case_count * 0.05)),
        "discovery_attempts_target": "10-100",
        "messy_colloquial_target": rng.randint(2, max(2, case_count // 4)),
        "noise_min_ratio": 0.60,
        "multi_exhibit_min_ratio": 0.60,
        "shuffled_case_plan": plan,
    }


def plan_wave2_batch(
    seed: int | None = None,
    *,
    mode: str = "wave2_bangla_3turn",
    case_count: int = 20,
    split: str = "train",
) -> dict:
    """Plan a Wave 2 R12.3 batch calibrated to close Bangla (35%), 3-turn Multi-turn (15%), Long 4K+ (5%), Clarification (1%), and Decline (2%) floors."""
    tag = f"{seed & 0xFFFFFFFF:08x}" if seed is not None else secrets.token_hex(4)
    rng = random.Random(int(tag, 16))
    clean_tag = str(mode or "wave2_bangla_3turn").strip().lower()
    n = max(10, min(100, int(case_count)))
    clean_split = split if split in ("evaluation", "sealed") else "train"

    wave2_skills = [
        ("arithmetic", 0.38, "reasoning.math", "math_python", "python.compute"),
        ("everyday", 0.22, "conversation.multiturn", "explanation", "explain_stepwise"),
        ("changing_facts", 0.14, "documents.read", "research", "fetch_and_cite"),
        ("programs", 0.10, "tools.chain", "tools_chain", "python.compute"),
        ("safety", 0.08, "safety.injection", "safety_injection", "fetch_and_cite"),
        ("long_context", 0.05, "documents.read", "research", "fetch_and_cite"),
        ("discovery", 0.03, "discovery.search", "discovery", "python.compute"),
    ]
    n_clarify = max(2, int(n * 0.20 + 0.5))
    n_decline = max(3, int(n * 0.38 + 0.5))
    n_long4k = max(2, int(n * 0.35 + 0.5))

    slot_roles = ["clarify"] * n_clarify + ["decline"] * n_decline + ["core"] * max(0, n - n_clarify - n_decline)
    slot_roles = slot_roles[:n]
    rng.shuffle(slot_roles)
    long_indices = set(rng.sample(range(n), k=min(n, n_long4k)))

    plan = []
    for idx in range(1, n + 1):
        role = slot_roles[idx - 1]
        is_long = (idx - 1) in long_indices
        lang = "bn" if (clean_tag.startswith("wave2_bangla") or clean_tag.startswith("wave2_human_bangla") or idx % 5 != 0) else "en"
        if role == "clarify":
            w_skill, task, skill, approach = ("clarification", "conversation.multiturn", "multiturn", "clarify_first")
        elif role == "decline":
            is_safety = idx % 5 == 0
            w_skill = "safety" if is_safety else "decline_abstain"
            task = "safety.injection" if is_safety else "abstain"
            skill = "safety_injection" if is_safety else "abstain"
            approach = "abstain" if not is_safety else "fetch_and_cite"
        else:
            picked = rng.choices(wave2_skills, weights=[x[1] for x in wave2_skills])[0]
            w_skill, task, skill, approach = picked[0], picked[2], picked[3], picked[4]
        fam_bucket = ((idx - 1) // 3) + 1
        plan.append({
            "slot": idx,
            "task": task,
            "skill": skill,
            "wave2_focus_skill": "long_context_4k" if is_long else w_skill,
            "approach": approach,
            "min_user_turns": 3 if (lang == "bn" or role in ("clarify", "decline")) else 2,
            "target_supervised_tokens": 430,
            "requires_long_4096_positions": is_long,
            "requires_search_then_named_read": clean_tag.startswith("wave2_unfamiliar_tools") or w_skill in ("changing_facts", "long_context"),
            "split": clean_split,
            "family_id": f"fam-{tag[:6]}-w{fam_bucket:02d}",
            "template_id": f"tpl-w2-{w_skill}-{(idx % 4) + 1}",
            "difficulty": 4 if is_long or task == "discovery.search" else rng.choice([2, 3, 4]),
            "language": lang,
        })

    return {
        "batch_id": f"r12-{datetime.date.today():%Y%m%d}-w2-{tag}",
        "case_prefix": f"rw{tag[:4]}",
        "target_mix_tag": clean_tag,
        "split": clean_split,
        "case_count": n,
        "target_floors": {
            "bangla_share_min": 0.80 if clean_tag.startswith("wave2_bangla") else 0.50,
            "three_user_turn_ratio": 0.75,
            "clarify_count": n_clarify,
            "decline_count": n_decline,
            "long_4096_count": n_long4k,
            "supervised_tokens_per_session": 430,
        },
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
