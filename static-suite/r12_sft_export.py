"""Production SFT JSONL mixer & grouped train/val exporter for validated r12.1-zip/1 corpora."""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import random
import sys
import zipfile

from r12_corpus_audit import jaccard_similarity, normalize_for_similarity, simhash64, text_shingles
try:
    import r12_golden_eval
    import r12_reasoning
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_golden_eval
    import r12_reasoning
import r12_validator as r12
from r12_quality_manifest import QualityManifest, load_manifest
from r12_provenance import load_provenance


def _read_jsonl(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    return rows


def _group_bucket(group_key: str, val_ratio: float, seed: int) -> str:
    h = hashlib.sha256(f"{seed}:{group_key}".encode("utf-8")).digest()
    ratio = int.from_bytes(h[:4], "big") / 0x1_0000_0000
    return "val" if ratio < val_ratio else "train"


def _format_messages_for_sft(messages: list[dict], reasoning_style: str) -> list[dict]:
    if reasoning_style != "think_tag":
        return messages
    out: list[dict] = []
    for m in messages:
        msg = dict(m)
        if msg.get("role") == "assistant" and msg.get("tool_calls"):
            thought = r12_reasoning.extract_assistant_tool_reasoning(msg)
            msg.pop("reasoning_content", None)
            if thought and not thought.startswith("<thinking>"):
                msg["content"] = f"<thinking>\n{thought}\n</thinking>"
        out.append(msg)
    return out


def export_sft_dataset(
    r12_dir: str | Path,
    out_dir: str | Path,
    *,
    general_chat_jsonl: str | Path | None = None,
    safety_chat_jsonl: str | Path | None = None,
    general_share: float = 0.15,
    safety_share: float = 0.05,
    val_ratio: float = 0.05,
    dedupe_threshold: float = 0.85,
    validate_archives: bool = True,
    require_tool_reasoning: bool = False,
    reasoning_style: str = "preserve",
    holdout_jsonl: str | Path | None = None,
    include_evaluation_split: bool = False,
    quality_manifest: str | Path | QualityManifest | None = None,
    seed: int = 202612,
) -> dict:
    """Export validated r12.1-zip/1 cases + optional general/safety mix into family-grouped train.jsonl / val.jsonl."""
    src_root = Path(r12_dir)
    dst_root = Path(out_dir)
    dst_root.mkdir(parents=True, exist_ok=True)
    zip_paths = sorted(p for p in src_root.rglob("*.zip") if p.is_file())
    if not zip_paths:
        raise ValueError(f"No .zip archives found under {src_root}")

    rng = random.Random(seed)
    r12_rows: list[dict] = []
    seen_buckets: dict[tuple[str, str, int, int], list[set[str]]] = {}
    holdout_fps = r12_golden_eval.load_holdout_fingerprints(holdout_jsonl)
    skipped_invalid_zips: list[str] = []
    dropped_near_dups = 0
    dropped_holdout_leaks = 0
    total_tool_turns = 0
    reasoned_tool_turns = 0
    quality = load_manifest(quality_manifest) if isinstance(quality_manifest, (str, Path)) else quality_manifest
    archives_not_in_export: list[str] = []
    dropped_by_quality: Counter = Counter()

    for zp in zip_paths:
        raw = zp.read_bytes()
        quality_item = quality.archive(raw, load_provenance(zp.parent).get(zp.name)) if quality is not None else None
        if quality is not None and quality_item is None:
            archives_not_in_export.append(zp.name)
            continue
        if validate_archives:
            vres = r12.validate_r12_zip_bytes(
                raw,
                require_tool_reasoning=require_tool_reasoning,
                require_repo_grounding=require_tool_reasoning,
                require_course_correction=require_tool_reasoning,
                training_mode=True,
            )
            if not vres.get("ok"):
                skipped_invalid_zips.append(zp.name)
                continue
        with zipfile.ZipFile(zp, "r") as zf:
            man = json.loads(zf.read("manifest.json").decode("utf-8"))
            batch_id = str(man.get("batch_id") or zp.name)
            raw_case_lines = [ln for ln in zf.read("cases.jsonl").decode("utf-8").splitlines() if ln.strip()]
            id_to_family = {}
            parsed_batch_objs = []
            for ln in raw_case_lines:
                obj = json.loads(ln)
                parsed_batch_objs.append(obj)
                id_to_family[str(obj.get("case_id") or "").strip()] = str(obj.get("family_id") or "").strip()
            for c in parsed_batch_objs:
                if c.get("split") == "sealed" or (not include_evaluation_split and c.get("split") == "evaluation"):
                    continue
                weight = 1.0
                quality_reason = None
                if quality is not None:
                    decision = QualityManifest.decide(quality_item, str(c.get("case_id") or ""))
                    if not decision.include:
                        dropped_by_quality[decision.reason] += 1
                        continue
                    weight, quality_reason = decision.weight, decision.reason
                if r12_golden_eval.is_holdout_contaminated(f"{batch_id}:{c['case_id']}", c["messages"], holdout_fps):
                    dropped_holdout_leaks += 1
                    continue
                user_text = " ".join(str(m.get("content") or "") for m in c["messages"] if m.get("role") == "user")
                shingles = text_shingles(normalize_for_similarity(f"{user_text} {c.get('answer', '')}"), k=3)
                sig = simhash64(shingles)
                is_dup = False
                if not c.get("variant_of") and dedupe_threshold < 1.0 and len(shingles) >= 4:
                    for band in range(4):
                        bkey = (c["task"], c["language"], band, (sig >> (band * 16)) & 0xFFFF)
                        if any(jaccard_similarity(shingles, prev) >= dedupe_threshold for prev in seen_buckets.get(bkey, [])):
                            is_dup = True
                            break
                if is_dup:
                    dropped_near_dups += 1
                    continue
                if len(shingles) >= 4:
                    for band in range(4):
                        bkey = (c["task"], c["language"], band, (sig >> (band * 16)) & 0xFFFF)
                        seen_buckets.setdefault(bkey, []).append(shingles)

                r_stats = r12_reasoning.inspect_case_tool_reasoning(c["messages"])
                total_tool_turns += r_stats["turn_count"]
                reasoned_tool_turns += r_stats["reasoned_turn_count"]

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
                r12_rows.append({
                    "id": f"{batch_id}:{c['case_id']}",
                    "source": "craftly_r12_1",
                    "task": c["task"],
                    "skill": c.get("skill"),
                    "family_id": fam or None,
                    "template_id": c.get("template_id"),
                    "approach": c.get("approach"),
                    "language": c["language"],
                    "difficulty": c["difficulty"],
                    "variant_of": c.get("variant_of"),
                    "group_key": root_group,
                    "weight": weight,
                    "quality": quality_reason,
                    "messages": _format_messages_for_sft(c["messages"], reasoning_style),
                })

    all_rows = list(r12_rows)
    r12_count = len(r12_rows)
    core_share = max(0.01, 1.0 - general_share - safety_share)

    def _add_auxiliary(jsonl_path: str | Path | None, target_share: float, label: str) -> int:
        if not jsonl_path or target_share <= 0 or r12_count == 0:
            return 0
        pool = _read_jsonl(Path(jsonl_path))
        if not pool:
            return 0
        target_n = round(r12_count * (target_share / core_share))
        chosen = [pool[i % len(pool)] for i in range(target_n)] if len(pool) < target_n else rng.sample(pool, target_n)
        for idx, row in enumerate(chosen):
            all_rows.append({
                "id": str(row.get("id") or f"{label}-{idx}"),
                "source": label,
                "task": str(row.get("task") or label),
                "language": str(row.get("language") or "en"),
                "difficulty": int(row.get("difficulty") or 2),
                "variant_of": None,
                "group_key": f"{label}:{idx}",
                "weight": 1.0,
                "messages": row["messages"],
            })
        return len(chosen)

    gen_added = _add_auxiliary(general_chat_jsonl, general_share, "general_helpful")
    saf_added = _add_auxiliary(safety_chat_jsonl, safety_share, "safety_refusal")

    rng.shuffle(all_rows)
    train_rows, val_rows = [], []
    source_counts = Counter()
    for r in all_rows:
        source_counts[r["source"]] += 1
        split = _group_bucket(r["group_key"], val_ratio, seed)
        clean = {k: v for k, v in r.items() if k != "group_key"}
        if split == "val":
            val_rows.append(clean)
        else:
            train_rows.append(clean)

    (dst_root / "train.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in train_rows) + ("\n" if train_rows else ""),
        encoding="utf-8",
    )
    (dst_root / "val.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in val_rows) + ("\n" if val_rows else ""),
        encoding="utf-8",
    )
    summary = {
        "total_zips_scanned": len(zip_paths),
        "skipped_invalid_zips": skipped_invalid_zips,
        "r12_cases_exported": r12_count,
        "dropped_near_duplicates": dropped_near_dups,
        "dropped_holdout_leaks": dropped_holdout_leaks,
        "total_tool_turns": total_tool_turns,
        "reasoned_tool_turns": reasoned_tool_turns,
        "tool_reasoning_pct": round(reasoned_tool_turns * 100 / max(total_tool_turns, 1), 1) if total_tool_turns else 0.0,
        "quality_export_id": (quality.export or {}).get("id") if quality is not None else None,
        "archives_not_in_export": archives_not_in_export,
        "dropped_by_quality": dict(dropped_by_quality),
        "general_helpful_added": gen_added,
        "safety_refusal_added": saf_added,
        "train_count": len(train_rows),
        "val_count": len(val_rows),
        "source_mix": dict(source_counts),
        "train_jsonl": str(dst_root / "train.jsonl"),
        "val_jsonl": str(dst_root / "val.jsonl"),
    }
    (dst_root / "sft_manifest.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return summary


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Export validated r12.1-zip/1 corpora into SFT train/val JSONL")
    ap.add_argument("r12_dir", help="Directory containing r12.1-zip/1 .zip files")
    ap.add_argument("--out-dir", required=True, help="Output directory for train.jsonl, val.jsonl, sft_manifest.json")
    ap.add_argument("--general-chat", help="Optional JSONL of general helpful conversations (~15-20% share)")
    ap.add_argument("--safety-chat", help="Optional JSONL of safety/refusal calibration conversations (~5% share)")
    ap.add_argument("--general-share", type=float, default=0.15)
    ap.add_argument("--safety-share", type=float, default=0.05)
    ap.add_argument("--val-ratio", type=float, default=0.05)
    ap.add_argument("--dedupe-threshold", type=float, default=0.85)
    ap.add_argument("--no-validate", action="store_true", help="Skip re-running r12_validator on pre-validated archives")
    ap.add_argument("--require-tool-reasoning", action="store_true", help="Skip/reject archives that lack grounded tool-call reasoning")
    ap.add_argument("--reasoning-style", choices=["preserve", "think_tag"], default="preserve", help="Keep original messages or wrap tool-call reasoning in <thinking> blocks")
    ap.add_argument("--holdout-jsonl", help="Private Golden Holdout JSONL to quarantine from SFT exports")
    ap.add_argument("--quality-manifest", help="Merged training manifest from the website (r12_quality_manifest.py); drops and weights cases by human review")
    ap.add_argument("--seed", type=int, default=202612)
    args = ap.parse_args(argv)

    summary = export_sft_dataset(
        args.r12_dir,
        args.out_dir,
        general_chat_jsonl=args.general_chat,
        safety_chat_jsonl=args.safety_chat,
        general_share=args.general_share,
        safety_share=args.safety_share,
        val_ratio=args.val_ratio,
        dedupe_threshold=args.dedupe_threshold,
        validate_archives=not args.no_validate,
        require_tool_reasoning=args.require_tool_reasoning,
        reasoning_style=args.reasoning_style,
        holdout_jsonl=args.holdout_jsonl,
        quality_manifest=args.quality_manifest,
        seed=args.seed,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
