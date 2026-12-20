"""CSV companion guard (CORPUS-NOTE-20DEC), mirror of src/features/r12/r12.csvCompanion.ts.

A .csv exhibit is quoted as the CSV text itself. A companion .txt stays optional, but when
present it must be the CSV text unchanged; companions written as separate prose let
citations match the companion and miss the data.
"""
from __future__ import annotations

import re
from pathlib import Path


def _normalize_lines(text: str) -> str:
    return re.sub(r"\n+$", "", text.replace("\r\n", "\n").replace("\r", "\n"))


def csv_companion_error(cid: str, ex_id: str, ex_path: str, text_path: object, allowed_prefix: str, csv_text: str, members: dict) -> str | None:
    declared = text_path.strip() if isinstance(text_path, str) else ""
    candidates = (declared, str(Path(ex_path).with_suffix(".txt")), f"{ex_path}.txt")
    companion = next((p for p in candidates if p and p != ex_path and p.startswith(allowed_prefix) and p in members), None)
    if not companion:
        return None
    try:
        text = members[companion].decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return f'Case {cid}: companion file "{companion}" is not valid UTF-8'
    if _normalize_lines(text) == _normalize_lines(csv_text):
        return None
    return (
        f'Case {cid}: exhibit "{ex_id}" is a .csv, which is quoted as the CSV text itself, but its companion '
        f'"{companion}" holds different text; drop the companion (or make it identical to the CSV) and quote CSV rows '
        f'exactly, e.g. "Q3,baseline_load,93,kWh"'
    )
