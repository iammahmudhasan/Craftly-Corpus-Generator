"""Case fields from the CORPUS-NOTE-20DEC notes, mirror of src/features/r12/r12.noteFields.ts.

A present field must be right: answer_span {exhibit_id, char_start, char_end, occurrence?}
slices exactly the answer from the exhibit (code points), or a list of 2-8 spans with
spans_required "all" (only enough together, in source order) or "any"; script is
bn | latin | romanised | mixed;
refusal_kind is entity_missing | relation_missing and only on abstain cases. From
NOTE_FIELDS_REQUIRED_FROM every case needs script and every refusal needs refusal_kind.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone

VALID_SCRIPTS = frozenset({"bn", "latin", "romanised", "mixed"})
VALID_SPANS_REQUIRED = frozenset({"all", "any"})
MAX_LIST_SPANS = 8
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


def _list_span_error(cid: str, spans: list, mode: object, exhibit_texts: dict[str, str]) -> str | None:
    if str(mode) not in VALID_SPANS_REQUIRED:
        return f'Case {cid}: an answer_span list needs spans_required: "all" (the passages are only enough together) or "any" (each proves the answer alone)'
    if not 2 <= len(spans) <= MAX_LIST_SPANS:
        return f"Case {cid}: an answer_span list holds 2 to {MAX_LIST_SPANS} spans; use one object for a single span"
    seen: list[tuple[str, int, int]] = []
    for i, span in enumerate(spans):
        if not isinstance(span, dict):
            return f"Case {cid}: answer_span[{i}] must be an object {{exhibit_id, char_start, char_end}}"
        ex_id = str(span.get("exhibit_id") or "").strip() if isinstance(span.get("exhibit_id"), str) else ""
        text = exhibit_texts.get(ex_id)
        if text is None:
            return f'Case {cid}: answer_span[{i}] references unknown exhibit_id "{ex_id}"'
        cs, ce = span.get("char_start"), span.get("char_end")
        if not (_is_int(cs) and _is_int(ce) and 0 <= cs < ce <= len(text)):
            return f"Case {cid}: answer_span[{i}] char_start/char_end must be integers with 0 <= char_start < char_end <= {len(text)}"
        sliced = text[cs:ce]
        own = span.get("quote", span.get("text"))
        if own is not None and own != sliced:
            return f'Case {cid}: answer_span[{i}] quote must equal exhibit[char_start:char_end] ("{sliced[:60]}")'
        if "occurrence" in span:
            starts = _starts(text, sliced)
            occ = span["occurrence"]
            if not _is_int(occ) or occ < 1 or occ > len(starts) or starts[occ - 1] != cs:
                return f"Case {cid}: answer_span[{i}].occurrence {occ} does not start at char_start {cs}"
        for p_ex, p_start, p_end in seen:
            if p_ex != ex_id:
                continue
            if cs < p_end and p_start < ce:
                return f'Case {cid}: answer_span[{i}] overlaps an earlier span in "{ex_id}"; record separate passages'
            if mode == "all" and cs < p_start:
                return f'Case {cid}: answer_span[{i}] comes before an earlier span in "{ex_id}"; keep the source\'s own order'
        seen.append((ex_id, cs, ce))
    return None


def validate_note_fields(cid: str, case: dict, exhibit_texts: dict[str, str], now: float | None = None) -> str | None:
    is_refusal = case.get("task") == "abstain" or case.get("approach") == "abstain"
    if (time.time() if now is None else now) >= NOTE_FIELDS_REQUIRED_FROM:
        if case.get("script") in (None, ""):
            return f'Case {cid}: script is required on every case: "bn" (Bangla script), "latin" (English/Latin text), "romanised" (Bangla in Latin letters) or "mixed" (Bangla and English together)'
        if is_refusal and case.get("refusal_kind") in (None, ""):
            return f'Case {cid}: refusal_kind is required on every refusal: "entity_missing" (the thing is not in the sources) or "relation_missing" (the thing is there, the asked fact about it is not)'
    if isinstance(case.get("answer_span"), list):
        err = _list_span_error(cid, case["answer_span"], case.get("spans_required"), exhibit_texts)
        if err:
            return err
    elif case.get("answer_span") is not None:
        err = _answer_span_error(cid, case["answer_span"], case.get("answer"), exhibit_texts)
        if err:
            return err
    if "spans_required" in case and not isinstance(case.get("answer_span"), list):
        return f"Case {cid}: spans_required goes with an answer_span list (two or more passages)"
    if "script" in case and str(case["script"]) not in VALID_SCRIPTS:
        return f'Case {cid}: script must be "bn", "latin", "romanised" or "mixed", got "{str(case["script"])[:20]}"'
    if "refusal_kind" in case:
        if str(case["refusal_kind"]) not in VALID_REFUSAL_KINDS:
            return f'Case {cid}: refusal_kind must be "entity_missing" or "relation_missing", got "{str(case["refusal_kind"])[:30]}"'
        if not is_refusal:
            return f"Case {cid}: refusal_kind belongs only on abstain cases"
    return None
