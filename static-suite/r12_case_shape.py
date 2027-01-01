"""Templated cases, found before the upload (ADR 0019).

Mirrors src/features/r12/r12.caseShape.ts key for key: the first question and the last answer of a
case with every number masked, reduced to five keys. Cases that differ only in names and numbers
share a key. The server compares the keys with every earlier upload as well; this file compares the
cases it is given: one ZIP, or all ZIPs of a folder.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

NUMBERS = re.compile(r"[0-9\u09e6-\u09ef]+(?:[.,][0-9\u09e6-\u09ef]+)*")
TOKENS = re.compile(r"[a-z_]+|[\u0980-\u09ff]+|#")
BANDS, ROWS, MAX_TOKENS, MIN_TRIGRAMS = 5, 6, 4000, 8
MASK = 0xFFFFFFFF


def _mix(h: int) -> int:
    h = ((h ^ (h >> 16)) * 0x85EBCA6B) & MASK
    h = ((h ^ (h >> 13)) * 0xC2B2AE35) & MASK
    return h ^ (h >> 16)


def _hash_text(s: str) -> int:
    h = 0x811C9DC5
    for ch in s:
        h = ((h ^ ord(ch)) * 0x01000193) & MASK
    return h


SEEDS = [_mix(((i + 1) * 0x9E3779B1) & MASK) for i in range(BANDS * ROWS)]


def _text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    return " ".join(str(p.get("text") or "") if isinstance(p, dict) else str(p) for p in content)


def shape_keys(question: str, answer: str) -> list[int]:
    """Five signed 32-bit keys, or none when the case has too few words to compare."""
    text = NUMBERS.sub("#", unicodedata.normalize("NFC", f"{question} {answer}").lower())
    words = [_hash_text(w) for w in TOKENS.findall(text)[:MAX_TOKENS]]
    trigrams = {_mix(a ^ _mix(b ^ _mix(c))) for a, b, c in zip(words, words[1:], words[2:])}
    if len(trigrams) < MIN_TRIGRAMS:
        return []
    mins = [min(_mix(t ^ seed) for t in trigrams) for seed in SEEDS]
    keys = []
    for band in range(BANDS):
        h = band + 1
        for v in mins[band * ROWS:(band + 1) * ROWS]:
            h = _mix(h ^ v)
        keys.append(h - (1 << 32) if h >> 31 else h)
    return keys


def case_shape_keys(case: dict[str, Any]) -> list[int]:
    messages = [m for m in case.get("messages") or [] if isinstance(m, dict)]
    question = next((_text(m.get("content")) for m in messages if m.get("role") == "user"), "")
    answers = [t for t in (_text(m.get("content")) for m in messages if m.get("role") == "assistant") if t.strip()]
    return shape_keys(question, answers[-1] if answers else "")


def templated_cases(cases: list[dict[str, Any]], seen: dict[int, str] | None = None) -> tuple[str | None, dict[int, str]]:
    """The refusal the upload would give, or None, and the keys of these cases for the next ZIP.

    `seen` holds the keys of the ZIPs before this one, each with the case that made it.
    """
    seen, first, pairs = seen or {}, {}, []
    for case in cases:
        cid = str(case.get("case_id"))
        keys = case_shape_keys(case)
        like = next((first.get(k) or seen.get(k) for k in keys if k in first or k in seen), None)
        if like:
            pairs.append((cid, like))
        for k in keys:
            first.setdefault(k, cid)
    if len(cases) < 5 or len(pairs) * 5 < len(cases):
        return None, first
    shown = ", ".join(f"{cid} is worded like {like}" for cid, like in pairs[:12])
    return (
        f"Templated cases: {len(pairs)} of {len(cases)} cases repeat the wording of another case with only names or "
        f"numbers changed (the upload refuses a ZIP at 20%): {shown}. Write each of them new, from its own page; "
        "changing names or numbers does not help."
    ), first
