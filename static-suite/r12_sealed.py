"""The sealed pack (CORPUS-NOTE-20DEC-NIGHT §9), mirror of src/features/r12/r12.sealed.ts.

A split "sealed" case may not offer answer choices, and an answerable one has one exact
answer on one line of at most SEALED_ANSWER_MAX_CHARS characters.
"""
from __future__ import annotations

import re

SEALED_ANSWER_MAX_CHARS = 200
OPTION_LINE_RE = re.compile(r"^\s*\(?([A-Ea-eকখগঘঙ]|[1-5])[).:]\s+\S")
INLINE_OPTION_RE = re.compile(r"\(([A-Ea-eকখগঘঙ])\)\s*\S")
OPTIONS_WORD_RE = re.compile(r"\b(options|choices|choose one|which of the following)\b|বিকল্প(গুলো|সমূহ)?\s*[:ঃ]|নিচের কোনটি", re.I)


def offers_choices(text: str) -> bool:
    if OPTIONS_WORD_RE.search(text):
        return True
    labels = {m.group(1).lower() for line in text.split("\n") if (m := OPTION_LINE_RE.match(line))}
    if len(labels) >= 2:
        return True
    return len({m.group(1).lower() for m in INLINE_OPTION_RE.finditer(text)}) >= 2


def validate_sealed_case(cid: str, case: dict) -> str | None:
    if case.get("split") != "sealed":
        return None
    for m in case.get("messages") or []:
        if isinstance(m, dict) and m.get("role") == "user" and isinstance(m.get("content"), str) and offers_choices(m["content"]):
            return f"Case {cid}: a sealed question may not offer choices (multiple choice lets a guesser pass); ask for the exact answer"
    if case.get("task") == "abstain" or case.get("approach") == "abstain":
        return None
    answer = case.get("answer").strip() if isinstance(case.get("answer"), str) else ""
    if not answer:
        return f'Case {cid}: a sealed case needs its exact answer in "answer" (a number, a date, a name or a quoted line)'
    if "\n" in answer or len(answer) > SEALED_ANSWER_MAX_CHARS:
        return f"Case {cid}: a sealed answer is one exact value on one line of at most {SEALED_ANSWER_MAX_CHARS} characters (a number, a date, a name or a quoted line)"
    return None
