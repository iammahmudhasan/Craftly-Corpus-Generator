"""Self-citation guard (CORPUS-NOTE-16DEC).

Citations, passages and noise must quote a source exhibit, never what the assistant
itself wrote (e.g. a documents.create case citing its own slide title "স্লাইড ১: …").
Mirrors supabase/functions/corpus-upload/r12_self_citation.ts.
"""

from __future__ import annotations

import re
from typing import Any

SLIDE_LABEL_RE = re.compile(r"(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+", re.IGNORECASE)
SPAN_KEYS = ("citations", "passages", "noise")


def collect_deliverable_exhibit_ids(exhibits: Any) -> set[str]:
    out: set[str] = set()
    if not isinstance(exhibits, list):
        return out
    for ex in exhibits:
        if not isinstance(ex, dict):
            continue
        ex_id = str(ex.get("exhibit_id") or "").strip() if isinstance(ex.get("exhibit_id"), str) else ""
        if ex_id and (
            ex.get("role") == "deliverable"
            or ex.get("source_role") == "deliverable"
            or ex.get("kind") == "deliverable"
            or ex.get("is_deliverable") is True
        ):
            out.add(ex_id)
    return out


def _push_strings(value: Any, out: list[str], depth: int = 0) -> None:
    if depth > 8 or value is None:
        return
    if isinstance(value, str):
        out.append(value)
    elif isinstance(value, list):
        for v in value:
            _push_strings(v, out, depth + 1)
    elif isinstance(value, dict):
        for v in value.values():
            _push_strings(v, out, depth + 1)


def collect_assistant_authored_text(case: dict) -> str:
    parts: list[str] = []
    for m in case.get("messages") or []:
        if not isinstance(m, dict) or m.get("role") != "assistant":
            continue
        if isinstance(m.get("content"), str):
            parts.append(m["content"])
        for tc in m.get("tool_calls") or []:
            if isinstance(tc, dict):
                _push_strings(tc.get("arguments"), parts)
    _push_strings(case.get("answer"), parts)
    return "\n".join(parts)


def find_self_citation_error(cid: str, case: dict, deliverable_ex_ids: set[str]) -> str | None:
    authored: str | None = None
    for key in SPAN_KEYS:
        arr = case.get(key)
        if not isinstance(arr, list):
            continue
        for i, span in enumerate(arr):
            if not isinstance(span, dict):
                continue
            ex_id = span.get("exhibit_id").strip() if isinstance(span.get("exhibit_id"), str) else ""
            if ex_id and ex_id in deliverable_ex_ids:
                return (
                    f"Case {cid}: {key}[{i}] cites deliverable \"{ex_id}\" (the assistant's own output); "
                    "cite a source exhibit instead"
                )
            quote = span.get("quote") if isinstance(span.get("quote"), str) else ""
            if not quote or not SLIDE_LABEL_RE.search(quote):
                continue
            if authored is None:
                authored = collect_assistant_authored_text(case)
            for line in quote.split("\n"):
                heading = line.strip()
                if heading and SLIDE_LABEL_RE.search(heading) and heading in authored:
                    return (
                        f"Case {cid}: {key}[{i}] quotes the assistant's own slide heading \"{heading[:80]}\"; "
                        "a citation must point to source text in an exhibit, not to what the assistant wrote"
                    )
    return None
