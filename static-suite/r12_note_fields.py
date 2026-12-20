"""Case fields from the CORPUS-NOTE-20DEC notes, mirror of src/features/r12/r12.noteFields.ts.

A present field must be right: answer_span {exhibit_id, char_start, char_end, occurrence?}
slices exactly the answer from the exhibit (code points); script is bn | latin | romanised;
refusal_kind is entity_missing | relation_missing and only on abstain cases. From
NOTE_FIELDS_REQUIRED_FROM every case needs script and every refusal needs refusal_kind.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone

VALID_SCRIPTS = frozenset({"bn", "latin", "romanised"})
VALID_REFUSAL_KINDS = frozenset({"entity_missing", "relation_missing"})
# 00:00 Dhaka, 22 Dec 2026 (same instant as the TypeScript constant).
NOTE_FIELDS_REQUIRED_FROM = datetime(2026, 12, 21, 18, 0, tzinfo=timezone.utc).timestamp()


def _starts(hay: str, needle: str) -> list[int]:
    out, i = [], hay.find(needle)
    while needle and i >= 0:
        out.append(i)
        i = hay.find(needle, i + 1)
    return out


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _answer_span_error(cid: str, span: object, answer: object, exhibit_texts: dict[str, str]) -> str | None:
    if not isinstance(span, dict):
        return f"Case {cid}: answer_span must be an object {{exhibit_id, char_start, char_end, occurrence}}"
    ex_id = str(span.get("exhibit_id") or "").strip()
    text = exhibit_texts.get(ex_id)
    if text is None:
        return f'Case {cid}: answer_span references unknown exhibit_id "{ex_id}"'
    cs, ce = span.get("char_start"), span.get("char_end")
    if not (_is_int(cs) and _is_int(ce) and 0 <= cs < ce <= len(text)):
        return f"Case {cid}: answer_span char_start/char_end must be integers with 0 <= char_start < char_end <= {len(text)}"
    sliced = text[cs:ce]
    ans = str(answer if answer is not None else "").strip()
    if sliced != ans:
        return f'Case {cid}: answer_span text "{sliced[:60]}" must equal the answer "{ans[:60]}" exactly'
    starts = _starts(text, sliced)
    occ = span.get("occurrence", 1)
    if not _is_int(occ) or occ < 1:
        return f"Case {cid}: answer_span.occurrence must be an integer >= 1"
    if len(starts) > 1 and "occurrence" not in span:
        return f'Case {cid}: the answer occurs {len(starts)} times in "{ex_id}"; answer_span.occurrence must say which one'
    if occ > len(starts) or starts[occ - 1] != cs:
        return f"Case {cid}: answer_span.occurrence {occ} does not start at char_start {cs} (occurrences start at {', '.join(map(str, starts[:5]))})"
    return None


def validate_note_fields(cid: str, case: dict, exhibit_texts: dict[str, str], now: float | None = None) -> str | None:
    is_refusal = case.get("task") == "abstain" or case.get("approach") == "abstain"
    if (time.time() if now is None else now) >= NOTE_FIELDS_REQUIRED_FROM:
        if case.get("script") in (None, ""):
            return f'Case {cid}: script is required on every case: "bn" (Bangla script), "latin" (English/Latin text) or "romanised" (Bangla in Latin letters)'
        if is_refusal and case.get("refusal_kind") in (None, ""):
            return f'Case {cid}: refusal_kind is required on every refusal: "entity_missing" (the thing is not in the sources) or "relation_missing" (the thing is there, the asked fact about it is not)'
    if case.get("answer_span") is not None:
        err = _answer_span_error(cid, case["answer_span"], case.get("answer"), exhibit_texts)
        if err:
            return err
    if "script" in case and str(case["script"]) not in VALID_SCRIPTS:
        return f'Case {cid}: script must be "bn", "latin" or "romanised", got "{str(case["script"])[:20]}"'
    if "refusal_kind" in case:
        if str(case["refusal_kind"]) not in VALID_REFUSAL_KINDS:
            return f'Case {cid}: refusal_kind must be "entity_missing" or "relation_missing", got "{str(case["refusal_kind"])[:30]}"'
        if not is_refusal:
            return f"Case {cid}: refusal_kind belongs only on abstain cases"
    return None
