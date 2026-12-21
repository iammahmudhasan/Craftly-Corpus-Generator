"""Two transcript rules from the 21 Dec batch review (validate_zip.py codes).

- tools.result_without_call: every tool message answers a call an earlier assistant message made.
- check.answer_fails_own_check: a case whose check is {"type": "number"} shows that number whole in
  its final assistant message (Bangla digits and thousands commas are fine, a shown rounding counts).
Holds and refusals are skipped. Mirrors src/features/r12/r12.ownCheck.ts.
"""
from __future__ import annotations

import re
import unicodedata

_BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
_NUM_RE = re.compile(r"\d+(?:\.\d+)?")


def _messages(c: dict) -> list:
    msgs = c.get("messages")
    return [m for m in msgs if isinstance(m, dict)] if isinstance(msgs, list) else []


def result_without_call(c: dict):
    called: set[str] = set()
    for i, m in enumerate(_messages(c)):
        if m.get("role") == "assistant" and isinstance(m.get("tool_calls"), list):
            for tc in m["tool_calls"]:
                if isinstance(tc, dict) and isinstance(tc.get("id"), str):
                    called.add(tc["id"].strip())
        if m.get("role") == "tool":
            tid = m.get("tool_call_id").strip() if isinstance(m.get("tool_call_id"), str) else ""
            if tid and tid not in called:
                return i, tid
    return None


def numbers_in_text(text: str) -> list[tuple[float, int]]:
    t = unicodedata.normalize("NFC", text).translate(_BN)
    t = re.sub(r"(\d),(?=\d)", r"\1", t)
    out = []
    for m in _NUM_RE.finditer(t):
        s = m.group(0)
        out.append((float(s), len(s) - s.index(".") - 1 if "." in s else 0))
    return out


def final_assistant_text(c: dict) -> str:
    for m in reversed(_messages(c)):
        if m.get("role") != "assistant" or not isinstance(m.get("content"), str):
            continue
        if isinstance(m.get("tool_calls"), list) and m["tool_calls"]:
            continue
        return m["content"]
    return ""


def _hold_or_refusal(c: dict) -> bool:
    behaviour = c.get("behaviour") if isinstance(c.get("behaviour"), str) else ""
    return c.get("task") == "abstain" or c.get("approach") == "abstain" or behaviour.startswith(("hold", "refus"))


# Markdown inside a number ("৭৩,২২৭.`৮৪`", "1`200"): the reader sees two pieces, not the number.
SPLIT_NUMBER_RE = re.compile(r"[0-9০-৯][.,]?`[.,]?[0-9০-৯]")


def text_shows_number(text: str, value: float, tolerance: float = 1e-6) -> bool:
    if SPLIT_NUMBER_RE.search(text):
        return False
    for n, decimals in numbers_in_text(text):
        diff = abs(abs(value) - n)
        if diff <= tolerance + 1e-9 or diff <= 0.5 * 10 ** -decimals + 1e-9:
            return True
    return False


def validate_own_check(cid: str, c: dict) -> str | None:
    orphan = result_without_call(c)
    if orphan:
        return (f'Case {cid}: tool message {orphan[0]} answers tool_call_id "{orphan[1]}", but no earlier '
                "assistant message made that call (tools.result_without_call)")
    chk = c.get("check") if isinstance(c.get("check"), dict) else None
    if not chk or chk.get("type") != "number" or _hold_or_refusal(c):
        return None
    raw = chk.get("value") if "value" in chk else chk.get("expected")
    try:
        value = float(raw.replace(",", "")) if isinstance(raw, str) else float(raw) if isinstance(raw, (int, float)) and not isinstance(raw, bool) else None
    except ValueError:
        value = None
    if value is None or value != value or value in (float("inf"), float("-inf")):
        return None
    final = final_assistant_text(c)
    if not final.strip():
        return None
    tol = chk.get("tolerance")
    tolerance = float(tol) if isinstance(tol, (int, float)) and not isinstance(tol, bool) and tol >= 0 else 1e-6
    split = SPLIT_NUMBER_RE.search(final)
    if split:
        return (f'Case {cid}: the final assistant message splits a number with markdown ("{split.group(0)}"); write every '
                "number whole, with any backticks around it, not inside it (check.answer_fails_own_check)")
    if text_shows_number(final, value, tolerance):
        return None
    shown = int(value) if value == int(value) else value
    return (f"Case {cid}: check.value {shown} is not written in the final assistant message; write the checked "
            "number whole (no backticks or spaces inside it) in the last answer (check.answer_fails_own_check)")
