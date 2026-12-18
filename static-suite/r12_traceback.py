"""Compare python.run outputs that end in a traceback across Python versions.

Receipts are stamped on one interpreter (e.g. 3.11) and replayed on another
(e.g. 3.13). The traceback then differs only in decoration: caret/tilde marker
lines, echoed source lines, the temp directory the code ran in and line numbers
inside frozen stdlib modules. Two outputs match when the text before the
traceback, the frames (file basename, line, function) of non-frozen files and
the final exception line are all equal.
"""

from __future__ import annotations

import re

_FRAME_RE = re.compile(r'^\s*File "([^"]+)", line (\d+), in (.+?)\s*$')
_MARKER_RE = re.compile(r"^\s*[\^~]+\s*$")


def traceback_signature(text: str) -> tuple | None:
    """(prefix, frames, last line) for output that holds a traceback, else None."""
    lines = (text or "").rstrip("\n").splitlines()
    try:
        start = next(i for i, ln in enumerate(lines) if ln.startswith("Traceback (most recent call last):"))
    except StopIteration:
        return None
    frames: list[tuple[str, str, str]] = []
    tail: list[str] = []
    for ln in lines[start + 1 :]:
        m = _FRAME_RE.match(ln)
        if m:
            path, line_no, func = m.groups()
            if path.startswith("<frozen "):
                frames.append((path, "", func))
            else:
                frames.append((path.replace("\\", "/").rsplit("/", 1)[-1], line_no, func))
            tail = []
        elif ln.startswith((" ", "\t")) or _MARKER_RE.match(ln):
            continue  # echoed source line or caret marker: version-dependent
        elif ln.strip():
            tail.append(ln.strip())
    return ("\n".join(lines[:start]).strip(), tuple(frames), tail[-1] if tail else "")


def same_traceback_output(receipt: str, live: str) -> bool:
    a, b = traceback_signature(receipt), traceback_signature(live)
    return a is not None and a == b
