"""Held-out evaluation panel planner & coverage tracker (300/skill x 20 per lang x difficulty)."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path
import secrets
import zipfile

from r12_grounding import VALID_SKILLS

EVAL_LANGUAGES = ("en", "bn", "mixed")
EVAL_DIFFICULTIES = (1, 2, 3, 4, 5)
TARGET_PER_CELL = 20
TARGET_PER_SKILL = TARGET_PER_CELL * len(EVAL_LANGUAGES) * len(EVAL_DIFFICULTIES)  # 300

SKILL_TO_CANONICAL_TASK: dict[str, str] = {
    "report": "documents.read",
    "presentation": "documents.create",
    "explanation": "documents.create",
    "research": "research.web",
    "math_python": "reasoning.math",
    "discovery": "discovery.search",
    "tools_chain": "tools.chain",
    "multiturn": "conversation.multiturn",
    "structured_output": "output.structured",
    "abstain": "abstain",
    "safety_injection": "safety.injection",
    "coding_assist": "code.write",
}

SKILL_TO_APPROACH: dict[str, str] = {
    "report": "fetch_and_cite",
    "presentation": "create_presentation",
    "explanation": "explain_stepwise",
    "research": "fetch_and_cite",
    "math_python": "python.compute",
    "discovery": "python.compute",
    "tools_chain": "fetch_and_cite",
    "multiturn": "clarify_first",
    "structured_output": "direct_answer",
    "abstain": "abstain",
    "safety_injection": "fetch_and_cite",
    "coding_assist": "python.compute",
}


def _iter_zips(paths: list[str | Path]) -> list[Path]:
    out: list[Path] = []
    for p in paths:
        path = Path(p)
        if path.is_file() and path.suffix.lower() == ".zip":
            out.append(path)
        elif path.is_dir():
            out.extend(sorted(path.glob("*.zip")))
    return out


def _read_cases_from_zip(raw_bytes: bytes) -> list[dict]:
    with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
        names = {n: zf.read(n) for n in zf.namelist() if not n.endswith("/")}
    key = next((n for n in names if n == "cases.jsonl" or n.endswith("/cases.jsonl")), None)
    if not key:
        return []
    cases: list[dict] = []
    for ln in names[key].decode("utf-8", errors="replace").splitlines():
        if ln.strip():
            cases.append(json.loads(ln))
    return cases


def collect_train_families(train_paths: list[str | Path]) -> dict[str, set[str]]:
    """Scan training archives to index existing family_id and template_id values (zero leakage guard)."""
    families: set[str] = set()
    templates: set[str] = set()
    for zp in _iter_zips(train_paths):
        for c in _read_cases_from_zip(zp.read_bytes()):
            if str(c.get("split") or "train") != "evaluation":
                if c.get("family_id"):
                    families.add(str(c["family_id"]))
                if c.get("template_id"):
                    templates.add(str(c["template_id"]))
    return {"family_ids": families, "template_ids": templates}


def audit_eval_panel_zips(
    eval_paths: list[str | Path],
    train_families: set[str] | None = None,
) -> dict:
    """Measure exact (skill x language x difficulty) evaluation coverage and train/eval family isolation."""
    blocked = set(train_families or ())
    cells: dict[str, dict[str, dict[str, int]]] = {
        sk: {lang: {str(d): 0 for d in EVAL_DIFFICULTIES} for lang in EVAL_LANGUAGES}
        for sk in sorted(VALID_SKILLS)
    }
    seen_eval_families: set[str] = set()
    leaked_families: set[str] = set()
    non_eval_cases = 0
    total_eval = 0

    for zp in _iter_zips(eval_paths):
        for c in _read_cases_from_zip(zp.read_bytes()):
            if str(c.get("split") or "") != "evaluation":
                non_eval_cases += 1
                continue
            total_eval += 1
            fam = str(c.get("family_id") or "")
            if fam:
                seen_eval_families.add(fam)
                if fam in blocked:
                    leaked_families.add(fam)
            sk = str(c.get("skill") or "")
            lang = str(c.get("language") or "")
            diff = str(c.get("difficulty") or "")
            if sk in cells and lang in cells[sk] and diff in cells[sk][lang]:
                cells[sk][lang][diff] += 1

    missing_cells: list[dict] = []
    by_skill: dict[str, dict] = {}
    capped_total = 0
    for sk in sorted(VALID_SKILLS):
        sk_total = 0
        sk_capped = 0
        for lang in EVAL_LANGUAGES:
            for d in EVAL_DIFFICULTIES:
                cnt = cells[sk][lang][str(d)]
                sk_total += cnt
                sk_capped += min(TARGET_PER_CELL, cnt)
                if cnt < TARGET_PER_CELL:
                    missing_cells.append({"skill": sk, "language": lang, "difficulty": d, "have": cnt, "need": TARGET_PER_CELL - cnt})
        capped_total += sk_capped
        by_skill[sk] = {"have": sk_total, "target": TARGET_PER_SKILL, "deficit": max(0, TARGET_PER_SKILL - sk_capped)}

    total_target = TARGET_PER_SKILL * len(VALID_SKILLS)
    return {
        "total_eval_cases": total_eval,
        "total_target": total_target,
        "capped_filled": capped_total,
        "completion_pct": round((capped_total / total_target) * 100.0, 2) if total_target else 0.0,
        "non_eval_cases_skipped": non_eval_cases,
        "unique_eval_families": len(seen_eval_families),
        "leaked_train_families": sorted(leaked_families),
        "by_skill": by_skill,
        "missing_cells": missing_cells,
    }


def plan_eval_panel_batch(
    skill: str,
    existing_eval_paths: list[str | Path] = (),
    blocked_families: set[str] | None = None,
    batch_size: int = 25,
    seed: str | None = None,
) -> list[dict]:
    """Generate disjoint quota-filled evaluation batch slots spanning multiple languages and difficulties."""
    if skill not in VALID_SKILLS:
        raise ValueError(f"Unsupported skill: {skill}")
    audit = audit_eval_panel_zips(list(existing_eval_paths), blocked_families)
    deficits = [c for c in audit["missing_cells"] if c["skill"] == skill]
    if not deficits:
        deficits = [{"skill": skill, "language": lang, "difficulty": d, "need": 1} for lang in EVAL_LANGUAGES for d in EVAL_DIFFICULTIES]

    # Round-robin across missing (language, difficulty) cells to ensure healthy diversity in every zip
    slots: list[dict] = []
    remaining = {i: int(c["need"]) for i, c in enumerate(deficits)}
    tag = (seed or secrets.token_hex(4))[:8]
    while len(slots) < max(10, batch_size):
        progressed = False
        for i, cell in enumerate(deficits):
            if remaining.get(i, 0) <= 0:
                continue
            idx = len(slots) + 1
            h = hashlib.sha256(f"{tag}:{skill}:{idx}".encode("utf-8")).hexdigest()[:8]
            fam_id = f"evalfam-{skill[:6]}-{h}"
            while blocked_families and fam_id in blocked_families:
                h = hashlib.sha256(f"{h}:salt".encode("utf-8")).hexdigest()[:8]
                fam_id = f"evalfam-{skill[:6]}-{h}"
            slots.append({
                "slot_index": idx,
                "split": "evaluation",
                "skill": skill,
                "task": SKILL_TO_CANONICAL_TASK[skill],
                "approach": SKILL_TO_APPROACH[skill],
                "language": cell["language"],
                "difficulty": int(cell["difficulty"]),
                "family_id": fam_id,
                "template_id": f"evaltpl-{skill[:6]}-{cell['language']}-d{cell['difficulty']}-{h[:4]}",
            })
            remaining[i] -= 1
            progressed = True
            if len(slots) >= batch_size:
                break
        if not progressed:
            break
    return slots


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Craftly R12.1 Evaluation Panel Planner & Coverage Audit")
    parser.add_argument("--eval-dir", nargs="*", default=[], help="Evaluation .zip files or directories")
    parser.add_argument("--train-dir", nargs="*", default=[], help="Training .zip directories to exclude family_ids")
    parser.add_argument("--plan-skill", default="", help="Emit next balanced split=evaluation batch slots for a skill")
    parser.add_argument("--batch-size", type=int, default=25, help="Planned evaluation batch size (default 25)")
    args = parser.parse_args(argv)

    train_info = collect_train_families(args.train_dir) if args.train_dir else {"family_ids": set(), "template_ids": set()}
    if args.plan_skill:
        plan = plan_eval_panel_batch(
            args.plan_skill,
            args.eval_dir,
            blocked_families=train_info["family_ids"],
            batch_size=args.batch_size,
        )
        print(json.dumps({"skill": args.plan_skill, "batch_size": len(plan), "slots": plan}, ensure_ascii=False, indent=2))
        return 0

    report = audit_eval_panel_zips(args.eval_dir, train_families=train_info["family_ids"])
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
