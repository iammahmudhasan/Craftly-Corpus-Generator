"""The example batch in section O9 of the corpus generator prompt, as files and as a ZIP.

Each fenced block there is one file of the archive: the info string names the language and the
path (```jsonl cases.jsonl). The file is the block's text plus its final newline. The website
checks (scripts/lib/prompt-examples.checks.mjs) and test_prompt_examples.py both validate the
ZIP built here, so the prompt never shows an example the upload gate would refuse.

Usage: python3 -I static-suite/prompt_examples.py PROMPT.md OUT.zip
"""

from __future__ import annotations

import re
import sys
import zipfile
from pathlib import Path

PROMPT_NAME = "Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
SECTION_RE = re.compile(r"^### O9\. ", re.M)
BLOCK_RE = re.compile(r"^```(?:json|jsonl|text) ([A-Za-z0-9._/-]+)\n(.*?)\n```$", re.M | re.S)


def example_files(prompt_text: str) -> dict[str, str]:
    """Path to text for every file block of section O9, in the order the prompt shows them."""
    start = SECTION_RE.search(prompt_text)
    if not start:
        raise ValueError("prompt has no section O9 (the example batch)")
    files: dict[str, str] = {}
    for m in BLOCK_RE.finditer(prompt_text, start.end()):
        path, body = m.group(1), m.group(2) + "\n"
        if path in files:
            raise ValueError(f"example file {path} appears twice")
        files[path] = body
    for need in ("manifest.json", "cases.jsonl"):
        if need not in files:
            raise ValueError(f"example batch has no {need}")
    return files


def write_example_zip(prompt_text: str, out_path: str | Path) -> dict[str, str]:
    files = example_files(prompt_text)
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
        for path, body in files.items():
            z.writestr(path, body.encode("utf-8"))
    return files


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__.strip().splitlines()[-1])
    write_example_zip(Path(sys.argv[1]).read_text(encoding="utf-8"), sys.argv[2])
