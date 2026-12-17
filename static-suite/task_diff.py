"""Strict unified diffs for craftly-task/1 packages (ADR 0014).

`apply_patch` refuses any hunk whose context does not match exactly, so a reference
fix either applies cleanly to repo/ or the package is rejected.
"""
from __future__ import annotations

import difflib
import re
from dataclasses import dataclass

from task_package import TaskPackageError, safe_path


@dataclass
class Hunk:
    old_start: int
    new_start: int
    lines: list[str]  # each starts with ' ', '-' or '+'


@dataclass
class FilePatch:
    old_path: str | None  # None for a new file
    new_path: str | None  # None for a deleted file
    hunks: list[Hunk]


_HUNK_RE = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")


def _diff_path(raw: str) -> str | None:
    p = raw.split("\t", 1)[0].strip()
    if p == "/dev/null":
        return None
    if p.startswith(("a/", "b/")):
        p = p[2:]
    return safe_path(p)


def parse_unified_diff(text: str) -> list[FilePatch]:
    lines = text.split("\n")
    out: list[FilePatch] = []
    i = 0
    while i < len(lines):
        if not (lines[i].startswith("--- ") and i + 1 < len(lines) and lines[i + 1].startswith("+++ ")):
            i += 1
            continue
        fp = FilePatch(_diff_path(lines[i][4:]), _diff_path(lines[i + 1][4:]), [])
        if fp.old_path is None and fp.new_path is None:
            raise TaskPackageError("diff entry with /dev/null on both sides")
        if fp.old_path and fp.new_path and fp.old_path != fp.new_path:
            raise TaskPackageError("renames are not supported in patch.diff")
        i += 2
        while i < len(lines) and lines[i].startswith("@@"):
            m = _HUNK_RE.match(lines[i])
            if not m:
                raise TaskPackageError(f"bad hunk header: {lines[i]!r}")
            old_n = int(m.group(2)) if m.group(2) is not None else 1
            new_n = int(m.group(4)) if m.group(4) is not None else 1
            hunk = Hunk(int(m.group(1)), int(m.group(3)), [])
            i += 1
            seen_old = seen_new = 0
            while i < len(lines) and (seen_old < old_n or seen_new < new_n):
                ln = lines[i]
                i += 1
                if ln.startswith("\\"):
                    continue
                tag = ln[:1] if ln else " "
                if tag not in (" ", "-", "+"):
                    raise TaskPackageError(f"bad diff line: {ln!r}")
                hunk.lines.append(tag + ln[1:])
                seen_old += tag in (" ", "-")
                seen_new += tag in (" ", "+")
            if seen_old != old_n or seen_new != new_n:
                raise TaskPackageError("hunk line counts do not match its header")
            while i < len(lines) and lines[i].startswith("\\"):
                i += 1
            fp.hunks.append(hunk)
        if not fp.hunks:
            raise TaskPackageError(f"diff entry for {fp.new_path or fp.old_path} has no hunks")
        out.append(fp)
    if not out:
        raise TaskPackageError("patch.diff contains no file changes")
    return out


def patch_paths(text: str) -> set[str]:
    return {p for fp in parse_unified_diff(text) for p in (fp.old_path, fp.new_path) if p}


def apply_patch(files: dict[str, str], text: str) -> dict[str, str]:
    """Apply a unified diff strictly. Returns a new file map."""
    result = dict(files)
    for fp in parse_unified_diff(text):
        if fp.old_path is None:
            if fp.new_path in result:
                raise TaskPackageError(f"patch creates {fp.new_path}, which already exists")
            src: list[str] = []
        else:
            if fp.old_path not in result:
                raise TaskPackageError(f"patch changes {fp.old_path}, which does not exist")
            src = result[fp.old_path].split("\n")
        dst: list[str] = []
        pos = 0
        for h in fp.hunks:
            start = max(h.old_start - 1, 0)
            if start < pos:
                raise TaskPackageError(f"overlapping hunks in {fp.old_path}")
            dst.extend(src[pos:start])
            pos = start
            for ln in h.lines:
                tag, body = ln[0], ln[1:]
                if tag == "+":
                    dst.append(body)
                    continue
                if pos >= len(src) or src[pos] != body:
                    raise TaskPackageError(f"patch context does not match {fp.old_path} near line {pos + 1}")
                pos += 1
                if tag == " ":
                    dst.append(body)
        dst.extend(src[pos:])
        if fp.old_path is not None:
            del result[fp.old_path]
        if fp.new_path is not None:
            result[fp.new_path] = "\n".join(dst)
    return result


def make_patch(before: dict[str, str], after: dict[str, str]) -> str:
    """Unified diff from one file map to another (git-style a/ b/ paths)."""
    chunks: list[str] = []
    for path in sorted(set(before) | set(after)):
        old, new = before.get(path), after.get(path)
        if old == new:
            continue
        chunks.extend(
            difflib.unified_diff(
                old.split("\n") if old is not None else [],
                new.split("\n") if new is not None else [],
                fromfile=f"a/{path}" if old is not None else "/dev/null",
                tofile=f"b/{path}" if new is not None else "/dev/null",
                lineterm="",
                n=3,
            )
        )
    return "\n".join(chunks) + ("\n" if chunks else "")


def changed_new_lines(text: str) -> dict[str, set[int]]:
    """1-based new-side lines each patched file adds, plus the line after each deletion."""
    out: dict[str, set[int]] = {}
    for fp in parse_unified_diff(text):
        if fp.new_path is None:
            continue
        touched = out.setdefault(fp.new_path, set())
        for h in fp.hunks:
            line = max(h.new_start, 1)
            for ln in h.lines:
                if ln[0] == "+":
                    touched.add(line)
                    line += 1
                elif ln[0] == " ":
                    line += 1
                else:
                    touched.add(line)
    return out
