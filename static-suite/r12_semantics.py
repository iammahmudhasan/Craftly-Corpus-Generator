"""Semantic upload gates: dependent tool chains, correction follow-through, bn exhibit grounding, approach & format checks."""
from __future__ import annotations

import json
import re

_TRIVIAL_CALC_RE = re.compile(r"^\s*[\d০-৯]{1,3}\s*[+\-*/]\s*[\d০-৯]{1,3}\s*$")
_CORRECTION_CUE_RE = re.compile(
    r"\b(?:actually|wait|correction|instead|not\s+that|wrong\s+one|ignore\s+my\s+earlier|change\s+(?:it|that|this)\s+to|switch\s+to)\b"
    r"|আসলে|সংশোধন|ভুল\s*বলেছি|ভুল\s*হয়েছে|বদলে|পরিবর্তে|না[,\s]+(?:ওটা|এটা)\s*(?:নয়|না)",
    re.IGNORECASE,
)
_ASK_SLIDES_RE = re.compile(
    r"\b(?:create|make|build|prepare|draft|design|write|generate|format|outline|produce|turn\s+(?:it|this)\s+into|present(?:\s+(?:it|this))?\s+as|give\s+me)\s+(?:a\s+|an\s+|the\s+|short\s+|concise\s+|clear\s+)?(?:presentation|slide\s*deck|slides)\b|\b(?:as\s+a\s+presentation|as\s+slides|in\s+slides|slide-by-slide|slide\s+deck\s+outline)\b|প্রেজেন্টেশন\s*(?:আকারে|বানা|তৈরি|লিখ|দাও|দিন|কর)|স্লাইড\s*(?:আকারে|বান|তৈরি|দাও|দিন|কর)",
    re.IGNORECASE,
)
_ASK_TABLE_RE = re.compile(
    r"\b(?:markdown\s+table|comparison\s+table|as\s+a\s+table|in\s+a\s+table)\b|টেবিল\s*আকারে|সারণি\s*আকারে",
    re.IGNORECASE,
)
_ASK_ONE_SENTENCE_RE = re.compile(r"\b(?:in\s+one\s+sentence|single\s+sentence|one-sentence)\b|এক\s*বাক্যে", re.IGNORECASE)
_ASK_BULLETS_RE = re.compile(r"\b(?:bullet\s*points|bulleted\s+list)\b|বুলেট\s*পয়েন্টে|বুলেট\s*তালিকা", re.IGNORECASE)
_SLIDE_HEADING_RE = re.compile(
    r"(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+",
    re.IGNORECASE,
)
_LIST_ITEM_RE = re.compile(r"(?:^|\n)\s*(?:[-*•]|[\d০-৯]+[.)])\s+\S")
_LINK_TOK_RE = re.compile(r"https?://[^\s\"'<>()]+|[A-Za-z0-9_.-]{3,}|\d{2,}")
_BN_CHAR_RE = re.compile(r"[\u0980-\u09FF]")
_LATIN_CHAR_RE = re.compile(r"[A-Za-z]")


_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def _extract_link_tokens(text: str) -> set[str]:
    tokens = {m.group(0).lower() for m in _LINK_TOK_RE.finditer(text)}
    for m in re.finditer(r"[\d০-৯]+", text):
        raw_num = m.group(0)
        tokens.add(raw_num)
        tokens.add(raw_num.translate(_BN_DIGITS))
    return tokens


def validate_dependent_tool_chain(cid: str, task: str, messages: list[dict]) -> None:
    """Enforce >=3 non-redundant dependent steps in tools.chain and block trivial standalone calc."""
    if task != "tools.chain":
        return

    calls: list[dict] = []
    results_by_id: dict[str, str] = {}
    for m in messages:
        if m.get("role") == "assistant":
            for tc in m.get("tool_calls") or []:
                calls.append({
                    "id": str(tc.get("id") or ""),
                    "name": str(tc.get("name") or ""),
                    "args": tc.get("arguments") if isinstance(tc.get("arguments"), dict) else {},
                })
        elif m.get("role") == "tool":
            results_by_id[str(m.get("tool_call_id") or "").strip()] = str(m.get("content") or "")

    if len(calls) < 3:
        raise ValueError(f"Case {cid}: tools.chain requires >=3 meaningful dependent tool calls (got {len(calls)})")

    sigs = {f"{c['name']}:{json.dumps(c['args'], sort_keys=True, ensure_ascii=False)}" for c in calls}
    if len(sigs) < 2:
        raise ValueError(f"Case {cid}: tools.chain cannot repeat identical tool+args to pad call count")

    prior_tokens: set[str] = set()
    has_error_retry = False
    has_causal_link = False
    seen_prior_error = False

    for i, c in enumerate(calls):
        res = results_by_id.get(c["id"], "")
        if c["name"] == "calc":
            expr = str(c["args"].get("expression") or "")
            if _TRIVIAL_CALC_RE.match(expr):
                nums = [tok for n in re.findall(r"[\d০-৯]+", expr) for tok in (n, n.translate(_BN_DIGITS))]
                if not any(n in prior_tokens for n in nums):
                    raise ValueError(f"Case {cid}: tools.chain trivial standalone calc('{expr}') is not allowed")
        if i > 0:
            if seen_prior_error:
                has_error_retry = True
            if _extract_link_tokens(json.dumps(c["args"], ensure_ascii=False)) & prior_tokens:
                has_causal_link = True
        if re.search(r"(?:error|timeout|failed|exception|not found|unavailable)", res, re.I):
            seen_prior_error = True
        prior_tokens |= _extract_link_tokens(res)

    if not has_causal_link and not has_error_retry and len(sigs) < 3:
        raise ValueError(f"Case {cid}: tools.chain steps lack observable dependency on prior tool outputs or failure recovery")


def validate_approach_and_presentation(
    cid: str,
    case: dict,
    last_assistant_text: str,
    exhibit_texts: dict[str, str] | None = None,
) -> None:
    """Enforce consistency between chosen approach, executed tools, and explicit user presentation requests."""
    approach = str(case.get("approach") or "").strip()
    skill = str(case.get("skill") or "").strip()
    task = str(case.get("task") or "").strip()
    messages = case.get("messages") if isinstance(case.get("messages"), list) else []

    used_tools: set[str] = set()
    user_turns = 0
    last_user_prompt = ""
    for m in messages:
        if m.get("role") == "user":
            user_turns += 1
            if isinstance(m.get("content"), str) and m["content"].strip():
                last_user_prompt = m["content"]
        if m.get("role") == "assistant":
            for tc in m.get("tool_calls") or []:
                if isinstance(tc.get("name"), str):
                    used_tools.add(tc["name"])

    if approach == "python.compute" and "python.run" not in used_tools and "calc" not in used_tools:
        raise ValueError(f"Case {cid}: approach 'python.compute' requires python.run or calc tool call")
    if approach == "fetch_and_cite" and not (used_tools & {"web.search", "web.fetch", "doc.read", "repo.search", "file.read"}) and not (case.get("citations") or []):
        raise ValueError(f"Case {cid}: approach 'fetch_and_cite' requires retrieval tool or grounded citations")
    if approach == "create_presentation" and skill != "presentation":
        raise ValueError(f"Case {cid}: approach 'create_presentation' must pair with skill 'presentation'")
    if approach == "create_report" and task != "documents.create":
        raise ValueError(f"Case {cid}: approach 'create_report' must pair with task 'documents.create'")
    if approach == "explain_stepwise" and skill != "explanation":
        raise ValueError(f"Case {cid}: approach 'explain_stepwise' must pair with skill 'explanation'")
    if approach == "abstain" and task != "abstain":
        raise ValueError(f"Case {cid}: approach 'abstain' must pair with task 'abstain'")
    if approach == "clarify_first" and user_turns < 2:
        raise ValueError(f"Case {cid}: approach 'clarify_first' requires >=2 user turns")

    if _ASK_SLIDES_RE.search(last_user_prompt):
        slides = case.get("slides") if isinstance(case.get("slides"), list) else None
        all_asst = "\n".join(m["content"] for m in messages if m.get("role") == "assistant" and isinstance(m.get("content"), str))
        ex_blob = "\n".join((exhibit_texts or {}).values())
        slide_corpus = f"{case.get('answer', '')}\n{all_asst}\n{last_assistant_text}\n{ex_blob}"
        count = len(slides) if slides else len(_SLIDE_HEADING_RE.findall(slide_corpus))
        if count < 3:
            raise ValueError(f"Case {cid}: user explicitly asked for slides/presentation but output lacks >=3 slides")
    if _ASK_TABLE_RE.search(last_user_prompt) and skill != "presentation" and task != "abstain" and approach != "abstain":
        table_corpus = f"{last_assistant_text}\n{case.get('answer') if isinstance(case.get('answer'), str) else ''}"
        if task == "documents.create" and exhibit_texts:
            table_corpus += "\n" + "\n".join(exhibit_texts.values())
        if "|" not in table_corpus:
            raise ValueError(f"Case {cid}: user explicitly requested a table format but assistant output has no table")
    if _ASK_BULLETS_RE.search(last_user_prompt) and len(_LIST_ITEM_RE.findall(last_assistant_text)) < 2:
        raise ValueError(f"Case {cid}: user explicitly requested bullet points but output has <2 list items")
    if _ASK_ONE_SENTENCE_RE.search(last_user_prompt) and len(last_assistant_text.strip()) > 450:
        raise ValueError(f"Case {cid}: user requested a single sentence response but output exceeds 450 chars")


def inspect_case_semantic_signals(case: dict, exhibit_texts: dict[str, str], last_assistant_text: str) -> dict:
    """Collect per-case user-correction follow-through and Bangla exhibit grounding telemetry."""
    messages = case.get("messages") if isinstance(case.get("messages"), list) else []
    seen_assistant = False
    pre_corr = ""
    saw_corr = False
    post_corr = ""

    for m in messages:
        content = m.get("content").strip() if isinstance(m.get("content"), str) else ""
        if m.get("role") == "assistant" and content:
            seen_assistant = True
            if not saw_corr:
                pre_corr = content
            else:
                post_corr = content
        elif m.get("role") == "user" and seen_assistant and _CORRECTION_CUE_RE.search(content):
            saw_corr = True
            post_corr = ""

    final_asst = post_corr or last_assistant_text.strip()
    has_honoured_correction = saw_corr and len(final_asst) >= 25 and final_asst != pre_corr

    bn_chars = sum(len(_BN_CHAR_RE.findall(txt)) for txt in exhibit_texts.values())
    latin_chars = sum(len(_LATIN_CHAR_RE.findall(txt)) for txt in exhibit_texts.values())
    has_text_exhibits = bool(exhibit_texts) and (bn_chars + latin_chars > 0)
    is_bn_grounded = (not has_text_exhibits) or bn_chars >= 25 or (bn_chars / (bn_chars + latin_chars) >= 0.4)

    return {
        "approach": str(case.get("approach") or "").strip(),
        "has_honoured_correction": has_honoured_correction,
        "has_text_exhibits": has_text_exhibits,
        "is_bn_grounded": is_bn_grounded,
    }


def validate_batch_semantic_quality(
    cases: list[dict],
    case_meta: list[dict],
    signals: list[dict],
    target_mix_tag: str = "",
) -> None:
    """Enforce batch-level approach diversity, user correction honouring, bn exhibit grounding, and eval panel spread."""
    n = len(cases)
    splits = {m["split"] for m in case_meta}
    distinct_skills = {m["skill"] for m in case_meta if m.get("skill")}
    if splits and splits <= {"evaluation", "sealed"} and len(distinct_skills) <= 2:
        if n >= 10:
            langs = {str(c.get("language") or "") for c in cases}
            diffs = {int(c.get("difficulty") or 0) for c in cases}
            if len(langs) < 2 and len(diffs) < 2:
                raise ValueError("Evaluation panel zip (>=10 cases) must span >=2 languages or >=2 difficulty levels")
        return
    if n < 10:
        return
    tag = str(target_mix_tag or "").strip().lower()
    is_wave2 = tag.startswith("wave2_")

    approaches = {s["approach"] for s in signals if s.get("approach")}
    if is_wave2:
        if tag in ("wave2_bangla_3turn", "wave2_human_bangla_supply") and len(approaches) < 2:
            raise ValueError(f"Wave 2 supply approach diversity too low ({len(approaches)}); combine clarify_first, abstain, and grounded answer approaches")
    else:
        if len(approaches) < 4:
            raise ValueError(f"Adaptive approach diversity too low ({len(approaches)}); require >=4 distinct approaches per batch")

        corr_count = sum(1 for s in signals if s.get("has_honoured_correction"))
        if corr_count < 1:
            raise ValueError("Batch must include >=1 multi-turn case where user corrects/refines assistant mid-conversation and final reply honours it")

    bn_with_ex = 0
    bn_grounded = 0
    for c, s in zip(cases, signals):
        if c.get("language") == "bn" and s.get("has_text_exhibits"):
            bn_with_ex += 1
            if s.get("is_bn_grounded"):
                bn_grounded += 1
    if bn_with_ex >= 2 and (bn_grounded / bn_with_ex) < 0.65:
        raise ValueError(f"Bangla grounding regression: only {bn_grounded}/{bn_with_ex} bn cases have Bangla exhibits (require >=65%)")
