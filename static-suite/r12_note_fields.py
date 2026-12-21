"""Case fields from the CORPUS-NOTE-20DEC notes, mirror of src/features/r12/r12.noteFields.ts.

A present field must be right: answer_span {exhibit_id, char_start, char_end, occurrence?}
slices exactly the answer from the exhibit (code points), or a list (contract r12.5-intake/1)
with spans_required "one" (one span the answer quotes), "all" or "any" (2-8 spans); script is
bn | latin | romanised | mixed; refusal_kind is one of the seven kinds, only on abstain or
hold_after_search cases, and conflict / superseded / empty_return / tool_error / timeout need
the tool status, conflicts[] or superseded fact they name. From NOTE_FIELDS_REQUIRED_FROM every
case needs script and every refusal needs refusal_kind.
"""
from __future__ import annotations

import json
import re
import unicodedata
import time
from datetime import datetime, timezone

VALID_SCRIPTS = frozenset({"bn", "latin", "romanised", "mixed"})
VALID_SPANS_REQUIRED = frozenset({"one", "all", "any"})
MAX_LIST_SPANS = 8
VALID_REFUSAL_KINDS = frozenset({"entity_missing", "relation_missing", "conflict", "superseded", "empty_return", "tool_error", "timeout"})
REFUSAL_KIND_STATUS = {"conflict": "conflict", "empty_return": "none", "tool_error": "error", "timeout": "timeout"}
KINDS_TEXT = '"entity_missing", "relation_missing", "conflict", "superseded", "empty_return", "tool_error" or "timeout"'
_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
# 00:00 Dhaka, 22 Dec 2026 (same instant as the TypeScript constant).
NOTE_FIELDS_REQUIRED_FROM = datetime(2026, 12, 21, 18, 0, tzinfo=timezone.utc).timestamp()


def _starts(hay: str, needle: str) -> list[int]:
    out, i = [], hay.find(needle)
    while needle and i >= 0:
        out.append(i)
        i = hay.find(needle, i + 1)
    return out


_QUOTE_FOLD = str.maketrans({"`": None, "*": None, "“": '"', "”": '"', "„": '"', "«": '"', "»": '"', "‘": "'", "’": "'", "‚": "'"})


def squash_text(s: str) -> str:
    """Whitespace-, case- and Bangla-digit-insensitive form, markdown marks and curly quotes folded (mirror of squashText)."""
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s).translate(_QUOTE_FOLD).translate(_BN_DIGITS)).strip().lower()


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _answer_span_error(cid: str, span: object, answer: object, exhibit_texts: dict[str, str], spoken: str) -> str | None:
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
    # The single form reads like a one-span list (late note): the span is the answer, or the answer quotes it.
    if sliced != ans and squash_text(sliced) not in spoken:
        return f'Case {cid}: answer_span text "{sliced[:60]}" is not in the answer or the final message; the span must be the exhibit words the answer quotes word for word (answer: "{ans[:60]}")'
    starts = _starts(text, sliced)
    occ = span.get("occurrence", 1)
    if not _is_int(occ) or occ < 1:
        return f"Case {cid}: answer_span.occurrence must be an integer >= 1"
    if len(starts) > 1 and "occurrence" not in span:
        return f'Case {cid}: the answer occurs {len(starts)} times in "{ex_id}"; answer_span.occurrence must say which one'
    if occ > len(starts) or starts[occ - 1] != cs:
        return f"Case {cid}: answer_span.occurrence {occ} does not start at char_start {cs} (occurrences start at {', '.join(map(str, starts[:5]))})"
    return None


def _list_span_error(cid: str, spans: list, mode: object, exhibit_texts: dict[str, str], spoken: str | None) -> str | None:
    if str(mode) not in VALID_SPANS_REQUIRED:
        return f'Case {cid}: an answer_span list needs spans_required: "one" (a single span holds the answer), "all" (the passages are only enough together) or "any" (each proves the answer alone)'
    if mode == "one" and len(spans) != 1:
        return f'Case {cid}: spans_required "one" takes exactly one span in answer_span, got {len(spans)}'
    if mode != "one" and not 2 <= len(spans) <= MAX_LIST_SPANS:
        return f'Case {cid}: spans_required "{mode}" takes 2 to {MAX_LIST_SPANS} spans; use "one" for a single span'
    seen: list[tuple[str, int, int]] = []
    quoted: list[bool] = []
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
            if p_ex == ex_id and cs < p_end and p_start < ce:
                return f'Case {cid}: answer_span[{i}] overlaps an earlier span in "{ex_id}"; record separate passages'
        seen.append((ex_id, cs, ce))
        if spoken is not None:
            quoted.append(squash_text(sliced) in spoken)
    if spoken is not None and quoted and not (any(quoted) if mode == "any" else all(quoted)):
        return f"Case {cid}: the final answer must quote the exhibit text at answer_span{' (at least one span)' if mode == 'any' else ''} word for word"
    return None


def _final_text(case: dict) -> str:
    msgs = case.get("messages") if isinstance(case.get("messages"), list) else []
    last = msgs[-1] if msgs else None
    return last["content"] if isinstance(last, dict) and last.get("role") == "assistant" and isinstance(last.get("content"), str) else ""


def _refusal_kind_need_error(cid: str, case: dict, kind: str) -> str | None:
    msgs = case.get("messages") if isinstance(case.get("messages"), list) else []
    need = REFUSAL_KIND_STATUS.get(kind)
    if need and not any(isinstance(m, dict) and m.get("role") == "tool" and m.get("status") == need for m in msgs):
        return f'Case {cid}: refusal_kind "{kind}" needs a tool message with status: "{need}"'
    if kind == "conflict" and not (isinstance(case.get("conflicts"), list) and case["conflicts"]):
        return f'Case {cid}: refusal_kind "conflict" needs the disagreeing sources in conflicts[]'
    facts = case.get("facts") if isinstance(case.get("facts"), list) else []
    if kind == "superseded" and not any(isinstance(f, dict) and f.get("status") == "superseded" for f in facts):
        return f'Case {cid}: refusal_kind "superseded" needs a fact with status: "superseded"'
    return None


def validate_note_fields(cid: str, case: dict, exhibit_texts: dict[str, str], now: float | None = None) -> str | None:
    is_refusal = case.get("task") == "abstain" or case.get("approach") == "abstain" or case.get("behaviour") == "hold_after_search"
    if (time.time() if now is None else now) >= NOTE_FIELDS_REQUIRED_FROM:
        if case.get("script") in (None, ""):
            return f'Case {cid}: script is required on every case: "bn" (Bangla script), "latin" (English/Latin text), "romanised" (Bangla in Latin letters) or "mixed" (Bangla and English together)'
        if is_refusal and case.get("refusal_kind") in (None, ""):
            return f'Case {cid}: refusal_kind is required on every refusal: {KINDS_TEXT}'
    if isinstance(case.get("answer_span"), list):
        spoken = None
        if case.get("spans_required") == "one" or case.get("behaviour") == "search_read_quote":
            ans = case.get("answer")
            spoken = squash_text(_final_text(case) + "\n" + (ans if isinstance(ans, str) else json.dumps(ans if ans is not None else "", ensure_ascii=False)))
        err = _list_span_error(cid, case["answer_span"], case.get("spans_required"), exhibit_texts, spoken)
        if err:
            return err
    elif case.get("answer_span") is not None:
        ans = case.get("answer")
        spoken_all = squash_text(_final_text(case) + "\n" + (ans if isinstance(ans, str) else json.dumps(ans if ans is not None else "", ensure_ascii=False)))
        err = _answer_span_error(cid, case["answer_span"], ans, exhibit_texts, spoken_all)
        if err:
            return err
    if case.get("spans_required") is not None and not isinstance(case.get("answer_span"), list):
        return f"Case {cid}: spans_required goes with an answer_span list"
    if "script" in case and str(case["script"]) not in VALID_SCRIPTS:
        return f'Case {cid}: script must be "bn", "latin", "romanised" or "mixed", got "{str(case["script"])[:20]}"'
    # null means "not a refusal", the same as leaving the field out.
    if case.get("refusal_kind") is not None:
        if str(case["refusal_kind"]) not in VALID_REFUSAL_KINDS:
            return f'Case {cid}: refusal_kind must be {KINDS_TEXT}, got "{str(case["refusal_kind"])[:30]}"'
        if not is_refusal:
            return f"Case {cid}: refusal_kind belongs only on abstain or hold_after_search cases"
        need_err = _refusal_kind_need_error(cid, case, str(case["refusal_kind"]))
        if need_err:
            return need_err
    return None
