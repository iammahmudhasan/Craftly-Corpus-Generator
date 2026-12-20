"""Human review before upload, in the intake contract's form (INTAKE-CONTRACT.md §10).

Each batch carries review-sheet.csv with exactly the columns case_id, reader_1, reader_2,
finding: two native readers who did not write the cases read a blind sample against its
sources. 200 cases, 100 with script "bn" and 100 from latin, romanised and mixed; a batch of
fewer than 200 cases is read whole. The sample is seeded from the batch's own case hashes,
so the gate can tell that a returned sheet belongs to this batch. reading.csv beside the
sheet holds what the readers read (question, answers, quotes, sources) and names no author,
contributor, drafting tool or template.

    write_sample(entries, out_dir)  -> review-sheet.csv (to fill), reading.csv, key.csv, sources/<case_id>/...
    check_sheet(entries, path)      -> {"attached", "rows", "defect_pct", "problems", ...}

finding is one of FINDINGS: "clean" or the one defect the readers found. The batch passes
at 3% or fewer cases with a finding other than clean. Put the signed sheet in the batch
folder, where intake_check.py (rules RS1, RS2) reads it.
"""
from __future__ import annotations

import csv
import hashlib
import pathlib
import random

SAMPLE_PER_GROUP = 100
MAX_DEFECT_PCT = 3.0
FINDINGS = ("clean", "quote_wrong", "answer_wrong", "unnatural_language", "question_leaks_answer", "refusal_not_justified")
SHEET_FIELDS = ["case_id", "reader_1", "reader_2", "finding"]
READING_FIELDS = ["case_id", "group", "question", "final_answer", "answer", "quotes", "is_refusal", "sources"]


def group_of(case: dict) -> str:
    """"bn" for script bn; "other" for latin, romanised and mixed. Without script, a Bangla-language case is bn."""
    script = str(case.get("script") or "")
    if script:
        return "bn" if script == "bn" else "other"
    return "bn" if str(case.get("language") or "") == "bn" else "other"


def draw(entries: list[dict]) -> list[dict]:
    """entries: {"hash", "archive", "case_id", "group", ...}. Same batch, same sample."""
    seed = hashlib.sha256("".join(sorted(e["hash"] for e in entries)).encode()).hexdigest()
    rng = random.Random(seed)
    if len(entries) < 2 * SAMPLE_PER_GROUP:
        return sorted(entries, key=lambda e: e["hash"])
    picked: list[dict] = []
    for group in ("bn", "other"):
        pool = sorted((e for e in entries if e["group"] == group), key=lambda e: e["hash"])
        picked.extend(rng.sample(pool, min(SAMPLE_PER_GROUP, len(pool))))
    return sorted(picked, key=lambda e: e["hash"])


def write_sample(entries: list[dict], out_dir: pathlib.Path, read_exhibit) -> int:
    """read_exhibit(archive, path) -> bytes | None. Returns the number of sampled cases."""
    sample = draw(entries)
    out_dir.mkdir(parents=True, exist_ok=True)
    with open(out_dir / "review-sheet.csv", "w", newline="", encoding="utf-8") as sf, \
            open(out_dir / "reading.csv", "w", newline="", encoding="utf-8") as rf, \
            open(out_dir / "key.csv", "w", newline="", encoding="utf-8") as kf:
        sheet = csv.DictWriter(sf, fieldnames=SHEET_FIELDS)
        reading = csv.DictWriter(rf, fieldnames=READING_FIELDS)
        key = csv.writer(kf)
        sheet.writeheader()
        reading.writeheader()
        key.writerow(["case_id", "archive"])
        for e in sample:
            src_dir = out_dir / "sources" / e["case_id"]
            files = []
            for ex in e["exhibits"]:
                data = read_exhibit(e["archive"], ex["path"])
                if data is None:
                    continue
                name = f"{ex['exhibit_id']}{pathlib.PurePosixPath(ex['path']).suffix}"
                src_dir.mkdir(parents=True, exist_ok=True)
                (src_dir / name).write_bytes(data)
                files.append(name)
            sheet.writerow({"case_id": e["case_id"], "reader_1": "", "reader_2": "", "finding": ""})
            reading.writerow({
                "case_id": e["case_id"], "group": e["group"], "question": e["question"][:2000],
                "final_answer": e["final"][:2000], "answer": e["answer"][:500], "quotes": e["quotes"][:2000],
                "is_refusal": "yes" if e["refusal"] else "no", "sources": " ".join(files),
            })
            key.writerow([e["case_id"], e["archive"]])
    return len(sample)


def check_sheet(entries: list[dict], path: pathlib.Path) -> dict:
    expected = {e["case_id"] for e in draw(entries)}
    problems: list[str] = []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        rows = list(reader)
        columns = list(reader.fieldnames or [])
    if columns != SHEET_FIELDS:
        problems.append(f"columns must be exactly {', '.join(SHEET_FIELDS)} (got {', '.join(columns) or 'none'})")
    got = {str(r.get("case_id") or "").strip() for r in rows}
    if got != expected:
        missing, extra = len(expected - got), len(got - expected)
        problems.append(f"sheet does not match this batch's sample ({missing} sampled cases missing, {extra} rows not in the sample)")
    defective = 0
    readers: set[str] = set()
    for r in rows:
        cid = str(r.get("case_id") or "").strip()
        r1, r2 = str(r.get("reader_1") or "").strip(), str(r.get("reader_2") or "").strip()
        if not r1 or not r2 or r1.lower() == r2.lower():
            problems.append(f"{cid}: needs two different readers")
        readers.update(x for x in (r1, r2) if x)
        finding = str(r.get("finding") or "").strip()
        if finding not in FINDINGS:
            problems.append(f"{cid}: finding must be one of {', '.join(FINDINGS)}")
        elif finding != "clean":
            defective += 1
    pct = round(100.0 * defective / len(rows), 2) if rows else 0.0
    if rows and pct > MAX_DEFECT_PCT:
        problems.append(f"{pct}% of sampled cases have a finding; the limit is {MAX_DEFECT_PCT}%")
    return {"attached": True, "rows": len(rows), "expected_rows": len(expected), "defective": defective, "defect_pct": pct, "readers": sorted(readers), "problems": problems[:50], "pass": not problems}
