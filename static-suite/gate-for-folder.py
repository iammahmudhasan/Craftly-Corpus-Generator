"""The batch gate in the form the corpus notes use:

    python3 -I gate-for-folder.py FIRST LAST report.json [--prior-hashes FILE] [options] FOLDER...

FIRST and LAST bound the archive numbers to check (the digits in names like
corpus_010155.zip; 0 99999999 means all). Everything else is passed to r12_batch_gate.py.
"""
from __future__ import annotations

import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import r12_batch_gate  # noqa: E402

NUMBER_RE = re.compile(r"(\d{3,})(?=\D*\.zip$)")


def main(argv: list[str]) -> int:
    if len(argv) < 4 or not argv[0].isdigit() or not argv[1].isdigit():
        print(__doc__, file=sys.stderr)
        return 2
    first, last, report, rest = int(argv[0]), int(argv[1]), argv[2], argv[3:]
    options, targets, i = [], [], 0
    takes_value = {"--prior-hashes", "--write-hashes", "--fixlist", "--report", "--review-sample", "--review-sheet"}
    while i < len(rest):
        if rest[i] in takes_value and i + 1 < len(rest):
            options += rest[i:i + 2]
            i += 2
        elif rest[i].startswith("--"):
            options.append(rest[i])
            i += 1
        else:
            targets.append(rest[i])
            i += 1
    picked = []
    for zp in r12_batch_gate._archives(targets):
        m = NUMBER_RE.search(zp.name)
        if m is None or first <= int(m.group(1)) <= last:
            picked.append(zp)
    if not picked:
        print(f"no archives numbered {first}-{last} in {' '.join(targets)}", file=sys.stderr)
        return 2
    return r12_batch_gate.main([str(zp) for zp in picked] + ["--report", report] + options)

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
