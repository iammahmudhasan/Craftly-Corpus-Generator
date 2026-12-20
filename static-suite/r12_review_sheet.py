"""Human review before upload (CORPUS-NOTE-20DEC-NIGHT §8).

Each batch: a blind sample of 200 cases (100 Bangla, 100 English or romanised) that two
native readers who did not write them read against their sources. The sample is drawn from
the batch's own case hashes, so the gate can tell that a returned sheet belongs to this
batch. The sheet shows no author, contributor, drafting tool or template.

    write_sample(entries, out_dir)  -> sheet.csv (to fill), key.csv, sources/<sample_id>/...
    check_sheet(entries, path)      -> {"attached", "rows", "defect_pct", "problems", ...}

A reader fills, on every row: reader_1, reader_2 (two different names) and defects, either
"none" or codes joined with ";" from DEFECT_CODES. The batch passes at 3% or fewer cases
with a defect.
"""
from __future__ import annotations

import csv
import hashlib
import pathlib
import random

SAMPLE_PER_GROUP = 100
MAX_DEFECT_PCT = 3.0
DEFECT_CODES = ("quote_wrong", "answer_wrong", "unnatural_bangla", "question_leaks_answer", "refusal_not_justified")
SHEET_FIELDS = ["sample_id", "group", "question", "final_answer", "answer", "quotes", "is_refusal", "sources", "reader_1", "reader_2", "defects", "notes"]


def group_of(case: dict) -> str:
    """Bangla: Bangla-language cases not written in Latin letters; everything else is English/romanised."""
    if str(case.get("language") or "") == "bn" and str(case.get("script") or "") != "romanised":
        return "bn"
    return "en_or_romanised"


def draw(entries: list[dict]) -> list[dict]:
    """entries: {"hash", "archive", "case_id", "group", ...}. Same batch, same sample."""
    seed = hashlib.sha256("".join(sorted(e["hash"] for e in entries)).encode()).hexdigest()
    rng = random.Random(seed)
    picked: list[dict] = []
    for group in ("bn", "en_or_romanised"):
        pool = sorted((e for e in entries if e["group"] == group), key=lambda e: e["hash"])
        picked.extend(rng.sample(pool, min(SAMPLE_PER_GROUP, len(pool))))
    picked.sort(key=lambda e: e["hash"])
    return [{**e, "sample_id": f"S{i + 1:03d}-{e['hash'][:8]}"} for i, e in enumerate(picked)]


def write_sample(entries: list[dict], out_dir: pathlib.Path, read_exhibit) -> int:
    """read_exhibit(archive, path) -> bytes | None. Returns the number of sampled cases."""
    sample = draw(entries)
    out_dir.mkdir(parents=True, exist_ok=True)
    with open(out_dir / "sheet.csv", "w", newline="", encoding="utf-8") as fh, open(out_dir / "key.csv", "w", newline="", encoding="utf-8") as kf:
        sheet = csv.DictWriter(fh, fieldnames=SHEET_FIELDS)
        key = csv.writer(kf)
        sheet.writeheader()
        key.writerow(["sample_id", "archive", "case_id"])
        for e in sample:
            src_dir = out_dir / "sources" / e["sample_id"]
            files = []
            for ex in e["exhibits"]:
                data = read_exhibit(e["archive"], ex["path"])
                if data is None:
                    continue
                name = f"{ex['exhibit_id']}{pathlib.PurePosixPath(ex['path']).suffix}"
                src_dir.mkdir(parents=True, exist_ok=True)
                (src_dir / name).write_bytes(data)
                files.append(name)
            sheet.writerow({
                "sample_id": e["sample_id"], "group": e["group"], "question": e["question"][:2000],
                "final_answer": e["final"][:2000], "answer": e["answer"][:500], "quotes": e["quotes"][:2000],
                "is_refusal": "yes" if e["refusal"] else "no", "sources": " ".join(files),
                "reader_1": "", "reader_2": "", "defects": "", "notes": "",
            })
            key.writerow([e["sample_id"], e["archive"], e["case_id"]])
    return len(sample)


def check_sheet(entries: list[dict], path: pathlib.Path) -> dict:
    expected = {e["sample_id"] for e in draw(entries)}
    problems: list[str] = []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    got = {str(r.get("sample_id") or "").strip() for r in rows}
    if got != expected:
        missing, extra = len(expected - got), len(got - expected)
        problems.append(f"sheet does not match this batch's sample ({missing} sampled cases missing, {extra} rows not in the sample)")
    defective = 0
    readers: set[str] = set()
    for r in rows:
        sid = str(r.get("sample_id") or "").strip()
        r1, r2 = str(r.get("reader_1") or "").strip(), str(r.get("reader_2") or "").strip()
        if not r1 or not r2 or r1.lower() == r2.lower():
            problems.append(f"{sid}: needs two different readers")
        readers.update(x for x in (r1, r2) if x)
        raw = str(r.get("defects") or "").strip().lower()
        codes = [x.strip() for x in raw.split(";") if x.strip()]
        if not codes:
            problems.append(f"{sid}: defects is empty; write none or the defect codes")
        elif codes != ["none"]:
            bad = [x for x in codes if x not in DEFECT_CODES]
            if bad:
                problems.append(f"{sid}: unknown defect code {bad[0]}")
            defective += 1
    pct = round(100.0 * defective / len(rows), 2) if rows else 0.0
    if rows and pct > MAX_DEFECT_PCT:
        problems.append(f"{pct}% of sampled cases have a defect; the limit is {MAX_DEFECT_PCT}%")
    return {"attached": True, "rows": len(rows), "expected_rows": len(expected), "defective": defective, "defect_pct": pct, "readers": sorted(readers), "problems": problems[:50], "pass": not problems}
