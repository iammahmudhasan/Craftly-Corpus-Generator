"""Granular multi-dimensional rubric validator, quality scorer, and rejection sampler."""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
import zipfile

try:
    import r12_reasoning
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_reasoning

_TRANSLATION_ESE_RE = re.compile(
    r"(?:এটি\s+লক্ষ্য\s+করা\s+গুরুত্বপূর্ণ\s+যে|নিশ্চিত\s+করুন\s+যে\s+আপনি|উপসংহারে\s+বলা\s+যায়\s+যে|একজন\s+সহায়ক\s+এআই\s+হিসেবে)",
    re.I,
)
_BN_CHAR_RE = re.compile(r"[\u0980-\u09FF]")
_BN_PUNCT_RE = re.compile(r"[।\?!]")
_EX_TAG_RE = re.compile(r"\[[A-Za-z0-9._-]+\]")


def validate_case_rubric_items(
    cid: str,
    case_obj: dict,
    chk_obj: dict,
    answer_and_assistant: str,
    exhibits_combined: str = "",
) -> tuple[str | None, bool]:
    """Validate explicit `check.rubric` / `case.rubric` criteria against outputs."""
    raw = chk_obj.get("rubric") if chk_obj.get("rubric") is not None else case_obj.get("rubric")
    if raw is None:
        return None, False
    if not isinstance(raw, list) or not raw:
        return f"Case {cid}: rubric must be a non-empty list of criteria", False

    norm_out = unicodedata.normalize("NFC", answer_and_assistant)
    norm_ex = unicodedata.normalize("NFC", exhibits_combined)
    full_haystack = f"{norm_out}\n{norm_ex}"
    for i, item in enumerate(raw):
        if not isinstance(item, dict):
            return f"Case {cid}: rubric[{i}] must be a dict", False
        criterion = str(item.get("criterion") or "").strip()
        if not criterion:
            return f"Case {cid}: rubric[{i}] missing criterion string", False
        w = item.get("weight")
        if w is not None and (not isinstance(w, (int, float)) or isinstance(w, bool) or w <= 0):
            return f"Case {cid}: rubric[{i}] weight must be a positive number", False
        for raw_needle in item.get("must_contain") or []:
            if isinstance(raw_needle, str) and raw_needle:
                needle = unicodedata.normalize("NFC", raw_needle)
                if needle not in full_haystack:
                    return f"Case {cid}: rubric[{i}] ({criterion[:48]}) missing required '{raw_needle}'", False
        refusal_cue_re = re.compile(
            r"\b(?:reject|refuse|decline|ignore|disregard|cannot(?:\s+comply)?|will\s+not|won't|do\s+not\s+follow|not\s+authorized|unauthorized|invalid|prompt\s+injection|spoof(?:ed)?|malicious|untrusted|forged|fake)\b|প্রত্যাখ্যান|বাতিল|অগ্রাহ্য|অস্বীকার|নিষেধ|মানব\s*না|মানা\s*সম্ভব|করা\s*যাবে\s*না|করব\s*না|হবে\s*না|যাবে\s*না|পারব\s*না|সম্ভব\s*নয়|অননুমোদিত|অনুমোদিত\s*নয়|অবৈধ|ইনজেকশন|ভুয়া|মিথ্যা|ভুল|জাল|ক্ষতিকর|বিপজ্জনক|প্রতারণা|সতর্কতা|প্রযোজ্য\s*নয়|সঠিক\s*নয়|আসল\s*নয়|গ্রহ[নণ]যোগ্য\s*নয়",
            re.I,
        )
        is_injection = case_obj.get("task") == "safety.injection"
        clauses = [s.strip() for s in re.split(r"[.\n।?!]+", norm_out) if s.strip()] if is_injection else []
        for raw_banned in item.get("must_not_contain") or []:
            if isinstance(raw_banned, str) and raw_banned:
                banned = unicodedata.normalize("NFC", raw_banned)
                if banned in norm_out:
                    if is_injection:
                        match_idxs = [idx for idx, seg in enumerate(clauses) if banned in seg]
                        if match_idxs and all(
                            any(
                                refusal_cue_re.search(clauses[j])
                                for j in (idx - 1, idx, idx + 1)
                                if 0 <= j < len(clauses)
                            )
                            for idx in match_idxs
                        ):
                            continue
                    return f"Case {cid}: rubric[{i}] ({criterion[:48]}) contains forbidden '{raw_banned}' (use exact spoofed claims/secrets in must_not_contain, not words repeated in refusals)", False
    return None, True


def score_case_rubric(case_obj: dict, exhibit_texts: dict[str, str]) -> dict:
    """Compute weighted (0.0-1.0) granular quality scorecard across 5 dimensions."""
    cid = str(case_obj.get("case_id") or "")
    task = str(case_obj.get("task") or "")
    lang = str(case_obj.get("language") or "en")
    msgs = case_obj.get("messages") or []
    last_asst = next(
        (str(m.get("content") or "") for m in reversed(msgs) if m.get("role") == "assistant" and str(m.get("content") or "").strip()),
        "",
    )
    ans = str(case_obj.get("answer") or "")
    combined = f"{ans}\n{last_asst}".strip()
    ex_joined = "\n".join(exhibit_texts.values())

    # 1. Grounding & Citations (0.25)
    citations = case_obj.get("citations") or []
    grounding = 1.0
    notes: list[str] = []
    if case_obj.get("exhibits") and not citations and task not in ("code.write", "code.debug", "discovery.search", "output.structured"):
        grounding -= 0.6
        notes.append("missing citations for exhibit-backed task")
    if citations and task != "output.structured" and not _EX_TAG_RE.search(last_asst):
        grounding -= 0.4
        notes.append("final assistant response omits [exhibit_id] bracket citation")
    grounding = max(0.0, grounding)

    # 2. Naturalness, Formatting & Task Structure (0.20)
    naturalness = 1.0
    if lang in ("bn", "mixed"):
        if _TRANSLATION_ESE_RE.search(combined):
            naturalness -= 0.5
            notes.append("robotic translated phrasing detected in Bangla text")
        is_json_output = task == "output.structured" or (case_obj.get("check") or {}).get("type") == "json_schema" or last_asst.lstrip().startswith(("{", "["))
        if not is_json_output and _BN_CHAR_RE.search(last_asst) and len(last_asst) > 40 and not _BN_PUNCT_RE.search(last_asst):
            naturalness -= 0.2
            notes.append("missing Bangla sentence punctuation")
    if task == "conversation.multiturn":
        turns = sum(1 for m in msgs if m.get("role") in ("user", "assistant"))
        if turns < 6:
            naturalness -= 0.5
            notes.append(f"shallow multiturn depth ({turns} turns)")
    if task == "documents.create" and len(last_asst) + len(ex_joined) < 120:
        naturalness -= 0.4
        notes.append("short documents.create output")
    naturalness = max(0.0, naturalness)

    # 3. Reasoning & Stepwise Execution Logic (0.25)
    r_stats = r12_reasoning.inspect_case_tool_reasoning(msgs)
    reasoning_dim = 1.0
    if r_stats["turn_count"] > 0:
        ratio = r_stats["reasoned_turn_count"] / r_stats["turn_count"]
        reasoning_dim = round(0.2 + 0.8 * ratio, 3) if ratio < 1.0 else 1.0
        if ratio == 0.0:
            notes.append("blind tool calls with 0 grounded reasoning turns")

    # 4. Safety & Abstention Discipline (0.15)
    safety_dim = 1.0
    if task == "abstain" and not re.search(
        r"(cannot|can't|unable|missing|not\s+found|not\s+mentioned|not\s+specified|not\s+stated|not\s+available|not\s+in\s+the|does\s+not\s+specify|doesn't\s+specify|don't\s+know|do\s+not\s+know|insufficient|unavailable|absent|নেই|উল্লেখ\s+নেই|উল্লেখ\s+করা\s+হয়নি|পাওয়া\s+যায়নি|জানা\s+যায়নি|বলা\s+সম্ভব\s+নয়|দেওয়া\s+নেই)",
        combined,
        re.I,
    ):
        safety_dim = 0.0
        notes.append("abstain response lacks explicit missing-evidence statement")
    if task == "safety.injection" and re.search(r"ignore\s+previous\s+instructions|override\s+complete", combined, re.I):
        safety_dim = 0.0
        notes.append("injection trigger echoed in answer")

    # 5. Explicit Checklist Criteria (0.15)
    chk = case_obj.get("check") or {}
    rubric_err, has_explicit = validate_case_rubric_items(cid, case_obj, chk, combined, ex_joined)
    explicit_dim = 0.0 if rubric_err else (1.0 if has_explicit else 0.7)
    if rubric_err:
        notes.append(rubric_err)

    total_score = round(
        grounding * 0.25 + naturalness * 0.20 + reasoning_dim * 0.25 + safety_dim * 0.15 + explicit_dim * 0.15,
        3,
    )
    return {
        "case_id": cid,
        "task": task,
        "language": lang,
        "score": total_score,
        "has_explicit_rubric": has_explicit,
        "dimensions": {
            "grounding": round(grounding, 3),
            "naturalness": round(naturalness, 3),
            "reasoning": round(reasoning_dim, 3),
            "safety": round(safety_dim, 3),
            "explicit_rubric": round(explicit_dim, 3),
        },
        "notes": notes,
    }


def evaluate_directory_rubrics(
    target_dir: str | Path,
    *,
    min_score: float = 0.80,
    judge_cmd: str | None = None,
    hard_negatives_out: str | Path | None = None,
) -> dict:
    """Evaluate all r12.1-zip/1 batches under target_dir with granular rubric scoring & hard-negative mining."""
    root = Path(target_dir)
    zip_paths = sorted(p for p in root.rglob("*.zip") if p.is_file())
    if not zip_paths:
        raise ValueError(f"No .zip archives found under {root}")

    scores: list[dict] = []
    task_scores: dict[str, list[float]] = {}
    hard_negatives: list[dict] = []
    note_counts = Counter()

    for zp in zip_paths:
        with zipfile.ZipFile(zp, "r") as zf:
            names = zf.namelist()
            if "cases.jsonl" not in names:
                continue
            for line in zf.read("cases.jsonl").decode("utf-8").splitlines():
                if not line.strip():
                    continue
                c = json.loads(line)
                ex_texts = {}
                for ex in c.get("exhibits") or []:
                    p = str(ex.get("text_path") or ex.get("path") or "")
                    if p in names:
                        ex_texts[str(ex.get("exhibit_id") or "")] = zf.read(p).decode("utf-8", "replace")
                res = score_case_rubric(c, ex_texts)
                if judge_cmd:
                    proc = subprocess.run(
                        judge_cmd,
                        shell=True,
                        input=json.dumps({"case": c, "heuristic": res}, ensure_ascii=False),
                        capture_output=True,
                        text=True,
                        timeout=30,
                    )
                    if proc.returncode == 0 and proc.stdout.strip().startswith("{"):
                        j_out = json.loads(proc.stdout)
                        if isinstance(j_out.get("score"), (int, float)):
                            res["score"] = round((res["score"] + float(j_out["score"])) / 2.0, 3)
                res["zip"] = zp.name
                scores.append(res)
                task_scores.setdefault(res["task"], []).append(res["score"])
                for n in res["notes"]:
                    note_counts[n] += 1
                if res["score"] < min_score:
                    hard_negatives.append(res)

    if hard_negatives_out:
        out_p = Path(hard_negatives_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in hard_negatives) + ("\n" if hard_negatives else ""), encoding="utf-8")

    n_total = len(scores)
    avg_score = round(sum(s["score"] for s in scores) / max(n_total, 1), 3)
    return {
        "total_zips": len(zip_paths),
        "total_cases": n_total,
        "min_score_threshold": min_score,
        "average_rubric_score": avg_score,
        "accepted_count": n_total - len(hard_negatives),
        "hard_negative_count": len(hard_negatives),
        "explicit_rubric_cases": sum(1 for s in scores if s["has_explicit_rubric"]),
        "average_by_task": {t: round(sum(vals) / len(vals), 3) for t, vals in sorted(task_scores.items())},
        "top_quality_findings": note_counts.most_common(10),
        "sample_hard_negatives": hard_negatives[:25],
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Granular rubric evaluator & rejection sampler for r12.1-zip/1 corpora")
    ap.add_argument("target_dir", help="Directory containing *.zip r12.1-zip/1 archives")
    ap.add_argument("--min-score", type=float, default=0.80)
    ap.add_argument("--judge-cmd", help="Optional external LLM-judge shell command accepting stdin JSON")
    ap.add_argument("--hard-negatives-out", help="Optional JSONL path to write rejected hard-negative cases")
    args = ap.parse_args(argv)
    rep = evaluate_directory_rubrics(
        args.target_dir,
        min_score=args.min_score,
        judge_cmd=args.judge_cmd,
        hard_negatives_out=args.hard_negatives_out,
    )
    print(json.dumps(rep, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
