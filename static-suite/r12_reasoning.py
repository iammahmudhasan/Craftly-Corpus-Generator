"""Grounded interleaved-reasoning evaluation & formatting helpers for r12.1-zip/1."""

from __future__ import annotations

import re

TRIVIAL_FILLER_RE = re.compile(
    r"^(?:ok|okay|thinking\.{0,3}|let'?s\s+check|checking\.{0,3}|running\s+tool\.{0,3}|calling\s+tool\.{0,3}|analy[sz]ing\.{0,3})$",
    re.I,
)


def extract_assistant_tool_reasoning(msg: dict) -> str:
    """Return trimmed intermediate reasoning text from `reasoning_content` or pre-tool `content`."""
    rc = msg.get("reasoning_content")
    if isinstance(rc, str) and rc.strip():
        return rc.strip()
    content = msg.get("content")
    return content.strip() if isinstance(content, str) else ""


def is_substantive_tool_reasoning(text: str) -> bool:
    """True when text contains concrete multi-word diagnosis/planning instead of generic filler."""
    trimmed = text.strip()
    if len(trimmed) < 12 or TRIVIAL_FILLER_RE.fullmatch(trimmed):
        return False
    return len(trimmed.split()) >= 3


def inspect_case_tool_reasoning(messages: list[dict]) -> dict[str, int]:
    """Count total tool-calling assistant turns and grounded reasoned turns for one case."""
    turn_count = 0
    reasoned_turn_count = 0
    edit_turn_count = 0
    reasoned_edit_turn_count = 0

    for msg in messages:
        if not isinstance(msg, dict) or msg.get("role") != "assistant":
            continue
        tcs = msg.get("tool_calls")
        if not isinstance(tcs, list) or not tcs:
            continue
        turn_count += 1
        has_edit = any(isinstance(tc, dict) and tc.get("name") == "file.edit" for tc in tcs)
        if has_edit:
            edit_turn_count += 1
        if is_substantive_tool_reasoning(extract_assistant_tool_reasoning(msg)):
            reasoned_turn_count += 1
            if has_edit:
                reasoned_edit_turn_count += 1

    return {
        "turn_count": turn_count,
        "reasoned_turn_count": reasoned_turn_count,
        "edit_turn_count": edit_turn_count,
        "reasoned_edit_turn_count": reasoned_edit_turn_count,
    }


def validate_case_tool_reasoning(cid: str, task: str, stats: dict[str, int]) -> str | None:
    """Return error string if a `code.debug` `file.edit` trajectory lacks grounded reasoning."""
    if task == "code.debug" and stats["edit_turn_count"] > 0 and stats["reasoned_edit_turn_count"] == 0 and stats["reasoned_turn_count"] == 0:
        return (
            f"Case {cid}: code.debug with file.edit must include grounded diagnosis/reasoning "
            "in assistant content or reasoning_content before tool_calls"
        )
    return None


def validate_batch_tool_reasoning(total_tool_turns: int, reasoned_tool_turns: int) -> str | None:
    """Reject substantive multi-case tool batches with zero grounded reasoning turns."""
    if total_tool_turns >= 10 and reasoned_tool_turns == 0:
        return (
            f"Batch has {total_tool_turns} assistant tool_call turns with 0 grounded reasoning traces; "
            "add concise hypothesis/diagnosis text in assistant content (or reasoning_content) before tool_calls"
        )
    return None
