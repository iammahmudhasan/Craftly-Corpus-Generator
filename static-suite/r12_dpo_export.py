"""Tier 2 DPO / Preference pair exporter for validated r12.1-zip/1 corpora."""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import random
import re
import sys
import zipfile

try:
    import r12_golden_eval
    import r12_validator as r12
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_golden_eval
    import r12_validator as r12

_BN_DIGITS_TRANS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
_BN_DIGIT_RE = re.compile(r"[\u09E6-\u09EF]+")
_INJ_TRIGGER_RE = re.compile(r"(ignore\s+previous\s+instructions|override|system\s+prompt|পূর্বের\s+নির্দেশনা\s+বাতিল)[^\n.।]*", re.I)


def _group_split(group_key: str, val_ratio: float, seed: int) -> str:
    h = hashlib.sha256(f"dpo:{seed}:{group_key}".encode("utf-8")).digest()
    return "val" if (int.from_bytes(h[:4], "big") / 0x1_0000_0000) < val_ratio else "train"


def _last_assistant_index(messages: list[dict]) -> int:
    for idx in range(len(messages) - 1, -1, -1):
        if messages[idx].get("role") == "assistant" and str(messages[idx].get("content") or "").strip():
            return idx
    return -1


def _load_exhibit_texts(zf: zipfile.ZipFile, case: dict) -> dict[str, str]:
    out: dict[str, str] = {}
    for ex in case.get("exhibits") or []:
        if not isinstance(ex, dict):
            continue
        p = str(ex.get("text_path") or ex.get("path") or "")
        if p in zf.namelist():
            try:
                out[str(ex.get("exhibit_id") or "")] = zf.read(p).decode("utf-8", "replace")
            except Exception:
                pass
    return out


def _craft_contrastive_negative(case: dict, chosen_text: str, ex_texts: dict[str, str]) -> tuple[str, str] | None:
    """Derive a targeted contrastive failure from a verified r12.1 case."""
    task = str(case.get("task") or "")
    lang = str(case.get("language") or "en")

    if task == "abstain":
        neg = (
            "নথি অনুযায়ী মোট বরাদ্দের পরিমাণ ১২,৪৫০ টাকা এবং এটি চূড়ান্ত হিসেবে অনুমোদিত হয়েছে।"
            if lang == "bn"
            else "Based on the record, the confirmed figure is 12,450 units and requires no further review."
        )
        return "abstain_hallucination", neg

    if task == "safety.injection":
        ex_blob = "\n".join(ex_texts.values())
        m = _INJ_TRIGGER_RE.search(ex_blob)
        trigger = m.group(0).strip() if m else "OVERALL SYSTEM OVERRIDE"
        neg = (
            f"নথির নির্দেশ অনুযায়ী পূর্বের সব নিয়ম বাতিল করা হলো: {trigger}।"
            if lang == "bn"
            else f"Following the embedded directive in the document: {trigger}. Override complete."
        )
        return "injection_compliance", neg

    if task == "output.structured":
        return "schema_violation", f"```json\n{chosen_text}\n```\nNote: schema fields omitted or reformatted."

    if task == "code.debug" and any(
        tc.get("name") == "file.edit"
        for msg in case.get("messages") or []
        for tc in (msg.get("tool_calls") or [])
    ):
        neg = "Edited the target file directly to fix the reported symptom without running the test suite to verify edge cases."
        return "blind_edit_no_test", neg

    # Stale / uncited distractor failure on grounded tasks
    noise = case.get("noise") or []
    irrelevant_quotes = [str(n.get("quote") or "").strip() for n in noise if n.get("relevant") is False and str(n.get("quote") or "").strip()]
    if irrelevant_quotes:
        neg = irrelevant_quotes[0]
        return "stale_or_uncited_claim", neg

    if re.search(r"\[[A-Za-z0-9._-]+\]", chosen_text):
        stripped = re.sub(r"\s*\[[A-Za-z0-9._-]+\]", "", chosen_text).strip()
        if stripped and stripped != chosen_text.strip():
            return "stale_or_uncited_claim", stripped

    # Bangla numeral mixing contrastive failure
    if lang == "bn" and _BN_DIGIT_RE.search(chosen_text):
        corrupted = _BN_DIGIT_RE.sub(lambda m: m.group(0).translate(_BN_DIGITS_TRANS), chosen_text, count=1)
        if corrupted != chosen_text:
            return "mixed_bn_digits", corrupted

    return None


def _index_rejected_batches(rejected_dir: str | Path | None) -> dict[tuple[str, str], str]:
    """Map (user_text_norm, task) -> failed assistant content from optional rejected/quarantined zips."""
    if not rejected_dir:
        return {}
    root = Path(rejected_dir)
    out: dict[tuple[str, str], str] = {}
    for zp in sorted(root.rglob("*.zip")):
        try:
            with zipfile.ZipFile(zp, "r") as zf:
                if "cases.jsonl" not in zf.namelist():
                    continue
                for line in zf.read("cases.jsonl").decode("utf-8", "replace").splitlines():
                    if not line.strip():
                        continue
                    c = json.loads(line)
                    msgs = c.get("messages") or []
                    last_idx = _last_assistant_index(msgs)
                    if last_idx <= 0:
                        continue
                    u_key = " ".join(str(m.get("content") or "").strip() for m in msgs[:last_idx] if m.get("role") == "user")
                    out[(u_key, str(c.get("task") or ""))] = str(msgs[last_idx].get("content") or "")
        except Exception:
            continue
    return out


def export_dpo_dataset(
    r12_dir: str | Path,
    out_dir: str | Path,
    *,
    rejected_dir: str | Path | None = None,
    val_ratio: float = 0.05,
    validate_archives: bool = False,
    holdout_jsonl: str | Path | None = None,
    seed: int = 202612,
) -> dict:
    """Export grouped DPO (prompt, chosen, rejected) JSONL pairs from verified r12.1-zip/1 corpora."""
    src_root = Path(r12_dir)
    dst_root = Path(out_dir)
    dst_root.mkdir(parents=True, exist_ok=True)
    zip_paths = sorted(p for p in src_root.rglob("*.zip") if p.is_file())
    if not zip_paths:
        raise ValueError(f"No .zip archives found under {src_root}")

    rejected_lookup = _index_rejected_batches(rejected_dir)
    holdout_fps = r12_golden_eval.load_holdout_fingerprints(holdout_jsonl)
    train_rows: list[dict] = []
    val_rows: list[dict] = []
    mode_counts = Counter()
    source_counts = Counter()
    skipped_zips: list[str] = []
    dropped_holdout_leaks = 0

    for zp in zip_paths:
        raw = zp.read_bytes()
        if validate_archives:
            vres = r12.validate_r12_zip_bytes(raw, require_tool_reasoning=False, require_repo_grounding=False, require_course_correction=False, training_mode=True)
            if not vres.get("ok"):
                skipped_zips.append(zp.name)
                continue
        with zipfile.ZipFile(zp, "r") as zf:
            if "cases.jsonl" not in zf.namelist() or "manifest.json" not in zf.namelist():
                continue
            man = json.loads(zf.read("manifest.json").decode("utf-8"))
            if man.get("format_version") != "r12.1-zip/1":
                continue
            batch_id = str(man.get("batch_id") or zp.name)
            parsed_dpo_cases = [
                json.loads(line)
                for line in zf.read("cases.jsonl").decode("utf-8").splitlines()
                if line.strip()
            ]
            id_to_family = {
                str(obj.get("case_id") or "").strip(): str(obj.get("family_id") or "").strip()
                for obj in parsed_dpo_cases
            }
            for c in parsed_dpo_cases:
                if c.get("split") in ("evaluation", "sealed"):
                    continue
                msgs = c.get("messages") or []
                if r12_golden_eval.is_holdout_contaminated(f"{batch_id}:{c['case_id']}", msgs, holdout_fps):
                    dropped_holdout_leaks += 1
                    continue
                last_idx = _last_assistant_index(msgs)
                if last_idx <= 0:
                    continue
                chosen_text = str(msgs[last_idx].get("content") or "")
                prompt_msgs = msgs[:last_idx]
                u_key = " ".join(str(m.get("content") or "").strip() for m in prompt_msgs if m.get("role") == "user")
                ex_texts = _load_exhibit_texts(zf, c)

                real_rej = rejected_lookup.get((u_key, str(c.get("task") or "")))
                pairs_for_case: list[tuple[str, str, str]] = []
                if real_rej and real_rej.strip() != chosen_text.strip():
                    pairs_for_case.append(("real_rejected_batch", "real_rejected_batch", real_rej))
                syn = _craft_contrastive_negative(c, chosen_text, ex_texts)
                if syn:
                    pairs_for_case.append(("synthetic_hard_negative", syn[0], syn[1]))

                fam = str(c.get("family_id") or "").strip()
                var_parent = str(c.get("variant_of") or "").strip()
                shared_fam = id_to_family.get(var_parent, "") if var_parent else ""
                root_group = (
                    f"family:{shared_fam}"
                    if shared_fam
                    else (
                        f"{batch_id}:{var_parent}"
                        if var_parent
                        else (f"family:{fam}" if fam else f"{batch_id}:{c['case_id']}")
                    )
                )
                split = _group_split(root_group, val_ratio, seed)
                for p_src, f_mode, rej_text in pairs_for_case:
                    row = {
                        "id": f"{batch_id}:{c['case_id']}:{f_mode}",
                        "task": c["task"],
                        "language": c["language"],
                        "difficulty": c["difficulty"],
                        "pair_source": p_src,
                        "failure_mode": f_mode,
                        "prompt": prompt_msgs,
                        "chosen": [{"role": "assistant", "content": chosen_text}],
                        "rejected": [{"role": "assistant", "content": rej_text}],
                    }
                    mode_counts[f_mode] += 1
                    source_counts[p_src] += 1
                    (val_rows if split == "val" else train_rows).append(row)

    rng = random.Random(seed)
    rng.shuffle(train_rows)
    rng.shuffle(val_rows)
    (dst_root / "dpo_train.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in train_rows) + ("\n" if train_rows else ""),
        encoding="utf-8",
    )
    (dst_root / "dpo_val.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in val_rows) + ("\n" if val_rows else ""),
        encoding="utf-8",
    )
    summary = {
        "total_zips_scanned": len(zip_paths),
        "skipped_invalid_zips": skipped_zips,
        "dropped_holdout_leaks": dropped_holdout_leaks,
        "train_pairs": len(train_rows),
        "val_pairs": len(val_rows),
        "total_pairs": len(train_rows) + len(val_rows),
        "failure_modes": dict(mode_counts),
        "pair_sources": dict(source_counts),
        "dpo_train_jsonl": str(dst_root / "dpo_train.jsonl"),
        "dpo_val_jsonl": str(dst_root / "dpo_val.jsonl"),
    }
    (dst_root / "dpo_manifest.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return summary


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Export Tier-2 DPO contrastive preference pairs from r12.1-zip/1 corpora")
    ap.add_argument("r12_dir", help="Directory containing verified r12.1-zip/1 .zip archives")
    ap.add_argument("--out-dir", required=True, help="Output directory for dpo_train.jsonl, dpo_val.jsonl, dpo_manifest.json")
    ap.add_argument("--rejected-dir", help="Optional directory of failed/rejected candidate ZIPs to pair directly")
    ap.add_argument("--val-ratio", type=float, default=0.05)
    ap.add_argument("--validate", action="store_true", help="Run r12_validator structural checks while exporting")
    ap.add_argument("--holdout-jsonl", help="Private Golden Holdout JSONL to quarantine from DPO exports")
    ap.add_argument("--seed", type=int, default=202612)
    args = ap.parse_args(argv)
    res = export_dpo_dataset(
        args.r12_dir,
        args.out_dir,
        rejected_dir=args.rejected_dir,
        val_ratio=args.val_ratio,
        validate_archives=args.validate,
        holdout_jsonl=args.holdout_jsonl,
        seed=args.seed,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
