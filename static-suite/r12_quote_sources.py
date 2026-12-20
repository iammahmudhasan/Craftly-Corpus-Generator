"""Quotes come from source text, mirror of src/features/r12/r12.quoteSources.ts.

Every quote in passages[], citations[] and noise[] must be a slice of the cited exhibit's own
text, so it may not cite a .pdf/.docx/.xlsx exhibit (its words are only in a companion .txt
the generator wrote) or the deliverable (role "deliverable"/"output", the assistant's own text).
"""
from __future__ import annotations

import posixpath

UNQUOTABLE_EXTS = frozenset({".pdf", ".docx", ".xlsx"})
OWN_TEXT_ROLES = frozenset({"deliverable", "output"})
QUOTE_LISTS = ("passages", "citations", "noise")


def validate_quote_sources(cid: str, case: dict) -> str | None:
    exhibits = {str(e.get("exhibit_id")).strip(): e for e in (case.get("exhibits") or []) if isinstance(e, dict) and isinstance(e.get("exhibit_id"), str)}
    for key in QUOTE_LISTS:
        items = case.get(key)
        if not isinstance(items, list):
            continue
        for i, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            ex_id = str(item.get("exhibit_id") or "").strip()
            ex = exhibits.get(ex_id)
            if ex is None:
                continue
            role = str(ex.get("role") or "").strip().lower()
            if role in OWN_TEXT_ROLES:
                return f'Case {cid}: {key}[{i}] cites "{ex_id}", the {role} the assistant writes; quote a source exhibit instead (quote must equal exhibit[char_start:char_end] of a source)'
            ext = posixpath.splitext(posixpath.basename(str(ex.get("path") or "")))[1].lower()
            if ext in UNQUOTABLE_EXTS:
                return f"Case {cid}: {key}[{i}] cites \"{ex_id}\" ({ext}); a quote must be a slice of the exhibit's own text, so give the source as a .txt/.md/.csv/.html exhibit and cite that (a {ext} file's words are only in its companion .txt)"
    return None
