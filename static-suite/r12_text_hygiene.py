"""Text hygiene (CORPUS-NOTE-20DEC-NIGHT §7), mirror of src/features/r12/r12.textHygiene.ts.

Every string in a case and every text exhibit is NFC, with no BOM, soft hyphen, zero-width
space, word joiner or direction mark; ZWJ/ZWNJ only between two Bangla characters (and ZWJ
inside an emoji sequence). Required from TEXT_HYGIENE_REQUIRED_FROM (00:00 Dhaka, 22 Dec 2026).
"""
from __future__ import annotations

import re
import time
import unicodedata
from datetime import datetime, timezone

TEXT_HYGIENE_REQUIRED_FROM = datetime(2026, 12, 21, 18, 0, tzinfo=timezone.utc).timestamp()

BANNED = {
    0xFEFF: "byte-order mark (U+FEFF)",
    0x00AD: "soft hyphen (U+00AD)",
    0x200B: "zero-width space (U+200B)",
    0x2060: "word joiner (U+2060)",
    0x200E: "left-to-right mark (U+200E)",
    0x200F: "right-to-left mark (U+200F)",
    0x061C: "Arabic letter mark (U+061C)",
    0x202A: "direction embedding (U+202A)",
    0x202B: "direction embedding (U+202B)",
    0x202C: "direction pop (U+202C)",
    0x202D: "direction override (U+202D)",
    0x202E: "direction override (U+202E)",
    0x2066: "direction isolate (U+2066)",
    0x2067: "direction isolate (U+2067)",
    0x2068: "direction isolate (U+2068)",
    0x2069: "direction isolate (U+2069)",
}
SUSPECT_RE = re.compile("[\ufeff\u00ad\u200b\u2060\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\u200c\u200d]")


def _bangla(cp: int | None) -> bool:
    return cp is not None and 0x0980 <= cp <= 0x09FF


def _emoji(cp: int | None) -> bool:
    return cp is not None and (cp >= 0x1F000 or 0x2600 <= cp <= 0x27BF or cp == 0xFE0F)


def text_hygiene_problem(text: str) -> str | None:
    if SUSPECT_RE.search(text):
        cps = [ord(ch) for ch in text]
        for i, cp in enumerate(cps):
            if cp in BANNED:
                return f"contains a {BANNED[cp]} at character {i}; remove it"
            if cp in (0x200C, 0x200D):
                prev = cps[i - 1] if i > 0 else None
                nxt = cps[i + 1] if i + 1 < len(cps) else None
                if not (_bangla(prev) and _bangla(nxt)) and not (cp == 0x200D and _emoji(prev) and _emoji(nxt)):
                    name = "zero-width joiner (U+200D)" if cp == 0x200D else "zero-width non-joiner (U+200C)"
                    return f"contains a {name} at character {i} that is not inside a Bangla word; keep joiners only where the spelling needs them"
    if unicodedata.normalize("NFC", text) != text:
        return "is not in Unicode NFC form; save the text NFC-normalised (for example য় as য + ়)"
    return None


def _walk(value: object, where: str) -> str | None:
    if isinstance(value, str):
        p = text_hygiene_problem(value)
        return f"{where} {p}" if p else None
    if isinstance(value, list):
        for i, v in enumerate(value):
            err = _walk(v, f"{where}[{i}]")
            if err:
                return err
    elif isinstance(value, dict):
        for k, v in value.items():
            err = _walk(v, f"{where}.{k}" if where else str(k))
            if err:
                return err
    return None


def validate_text_hygiene(cid: str, case: dict, exhibit_texts: dict[str, str], now: float | None = None) -> str | None:
    if (time.time() if now is None else now) < TEXT_HYGIENE_REQUIRED_FROM:
        return None
    err = _walk(case, "")
    if err:
        return f"Case {cid}: {err}"
    for ex_id, text in exhibit_texts.items():
        p = text_hygiene_problem(text or "")
        if p:
            return f'Case {cid}: exhibit "{ex_id}" {p}'
    return None
