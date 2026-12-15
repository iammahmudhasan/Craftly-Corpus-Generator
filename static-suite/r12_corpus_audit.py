"""Cross-batch semantic near-duplicate auditor & SFT readiness scorer for r12.1-zip/1."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata
import zipfile

try:
    import r12_entropy
    import r12_long_context
    import r12_reasoning
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_entropy
    import r12_long_context
    import r12_reasoning

_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+|[\u0980-\u09FF]+")
_NUM_NORM_RE = re.compile(r"[\u09E6-\u09EF0-9]+")
_ENTITY_CODE_RE = re.compile(
    r"\b(?:INC|SOP|INV|CLM|TKT|PRJ|CAPA|NCR|BATCH)-(?:[A-Z0-9]{2,8}-)*\d{2,5}\b"
)


def normalize_for_similarity(text: str) -> str:
    """Normalize NFC, lowercase ASCII, and collapse numbers to detect template clones."""
    nfc = unicodedata.normalize("NFC", text or "").lower()
    collapsed = _NUM_NORM_RE.sub("#", nfc)
    return " ".join(_TOKEN_RE.findall(collapsed) or collapsed.split())


def text_shingles(norm_text: str, k: int = 3) -> set[str]:
    tokens = norm_text.split()
    if len(tokens) < k:
        return {" ".join(tokens)} if tokens else set()
    return {" ".join(tokens[i : i + k]) for i in range(len(tokens) - k + 1)}


def jaccard_similarity(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    return inter / len(a | b) if inter else 0.0


def simhash64(shingles: set[str]) -> int:
    """Deterministic 64-bit SimHash for O(1) LSH band bucketing across 5,000+ zips."""
    if not shingles:
        return 0
    weights = [0] * 64
    for s in shingles:
        h = int.from_bytes(hashlib.blake2b(s.encode("utf-8"), digest_size=8).digest(), "little")
        for bit in range(64):
            weights[bit] += 1 if (h >> bit) & 1 else -1
    out = 0
    for bit, w in enumerate(weights):
        if w > 0:
            out |= 1 << bit
    return out


def audit_r12_directory(
    target_dir: str | Path,
    *,
    sim_threshold: float = 0.78,
    max_pairs: int = 100,
) -> dict:
    """Scan all *.zip r12.1 archives under target_dir for mix health, tropes, and near-duplicates."""
    root = Path(target_dir)
    zip_paths = sorted(p for p in root.rglob("*.zip") if p.is_file())
    if not zip_paths:
        raise ValueError(f"No .zip archives found under {root}")

    tasks = Counter()
    langs = Counter()
    diffs = Counter()
    program_stems = Counter()
    sys_prefixes = Counter()
    batch_sizes = Counter()
    task_signatures = Counter()
    open_licences = Counter()
    tool_names_used = Counter()
    authors_seen = Counter()
    mt_total = mt_10plus = tc_total = tc_recovery = 0
    noise_cases = noise_late_fix = long_docs = variant_cases = total_cases = open_license_seed_cases = 0
    total_tool_turns = reasoned_tool_turns = tool_cases = reasoned_tool_cases = 0
    code_debug_edit_cases = code_debug_grounded_cases = 0
    frontier_32k_cases = multi_exhibit_cases = multi_exhibit_2plus_cases = max_exhibit_chars = max_exhibit_tokens = 0
    multi_file_repo_cases = max_repo_files = 0
    grounding_cases = receipt_cases = presentation_cases = explanation_cases = 0
    rights_filled_cases = reviewed_cases = 0
    assistant_chars = tool_chars = 0
    family_splits: dict[str, set[str]] = defaultdict(set)
    splits_seen: Counter[str] = Counter()
    skills_seen: Counter[str] = Counter()
    approaches_seen: Counter[str] = Counter()

    records: list[dict] = []
    buckets: dict[tuple[int, int], list[int]] = defaultdict(list)
    entity_batches: dict[str, dict[str, dict]] = defaultdict(dict)

    for zp in zip_paths:
        with zipfile.ZipFile(zp, "r") as zf:
            names = zf.namelist()
            if "cases.jsonl" not in names or "manifest.json" not in names:
                continue
            man = json.loads(zf.read("manifest.json").decode("utf-8"))
            if man.get("format_version") != "r12.1-zip/1":
                continue
            batch_id = str(man.get("batch_id") or zp.name)
            for t in (man.get("tools_used") or []):
                if isinstance(t, dict) and t.get("name"):
                    tool_names_used[str(t["name"]).strip()] += 1
            for a in (man.get("authors") or []):
                if isinstance(a, str) and a.strip():
                    authors_seen[a.strip()] += 1
            zip_tasks = Counter()
            zip_case_count = 0

            long_cids: set[str] = set()
            ex_chars_by_cid: Counter[str] = Counter()
            ex_tokens_by_cid: Counter[str] = Counter()
            ex_pages_by_cid: Counter[str] = Counter()
            prog_files_by_cid: Counter[str] = Counter()
            for n in names:
                parts = n.split("/")
                if n.startswith("programs/") and len(parts) >= 3:
                    prog_files_by_cid[parts[1]] += 1
                    if n.endswith(".py"):
                        stem = Path(n).stem
                        if not stem.startswith("test_") and stem not in ("checker", "attempt1", "attempt2", "attempt3"):
                            program_stems[stem] += 1
                elif n.startswith("exhibits/") and len(parts) >= 3 and n.endswith(".txt"):
                    txt = zf.read(n).decode("utf-8", "replace")
                    cid_p = parts[1]
                    ex_chars_by_cid[cid_p] += len(txt)
                    ex_tokens_by_cid[cid_p] += r12_long_context.estimate_tokens(txt)
                    pg_cnt = len(re.findall(r"(?im)\[Page\s+\d+\]|^===\s*Page\s+\d+", txt))
                    ex_pages_by_cid[cid_p] = max(ex_pages_by_cid[cid_p], pg_cnt)
                    if len(txt) >= 15000 or pg_cnt >= 40:
                        long_cids.add(cid_p)
            long_docs += len(long_cids)
            for cid_p, cnt in prog_files_by_cid.items():
                max_repo_files = max(max_repo_files, cnt)
                if cnt >= 15:
                    multi_file_repo_cases += 1
            for cid_p, ch_len in ex_chars_by_cid.items():
                max_exhibit_chars = max(max_exhibit_chars, ch_len)
                max_exhibit_tokens = max(max_exhibit_tokens, ex_tokens_by_cid[cid_p])
                if ch_len >= 90000 or ex_pages_by_cid[cid_p] >= 100 or ex_tokens_by_cid[cid_p] >= 25000:
                    frontier_32k_cases += 1

            for line in zf.read("cases.jsonl").decode("utf-8").splitlines():
                if not line.strip():
                    continue
                c = json.loads(line)
                total_cases += 1
                zip_case_count += 1
                cid = str(c["case_id"])
                task = str(c["task"])
                zip_tasks[task] += 1
                lang = str(c["language"])
                diffs[int(c["difficulty"])] += 1
                tasks[task] += 1
                langs[lang] += 1
                if c.get("variant_of"):
                    variant_cases += 1

                msgs = c.get("messages", [])
                if msgs and msgs[0].get("role") == "system":
                    sys_prefixes[str(msgs[0].get("content") or "")[:64]] += 1
                conv_turns = sum(1 for m in msgs if m.get("role") in ("user", "assistant"))
                if task == "conversation.multiturn":
                    mt_total += 1
                    if conv_turns >= 10:
                        mt_10plus += 1
                if task == "tools.chain":
                    tc_total += 1
                    if any(
                        m.get("role") == "tool" and re.search(r"error|timeout|not_found|blocked", str(m.get("content") or ""), re.I)
                        for m in msgs
                    ):
                        tc_recovery += 1
                noise = c.get("noise") or []
                ex_list = c.get("exhibits") or []
                if len(ex_list) >= 3:
                    multi_exhibit_cases += 1
                if len(ex_list) >= 2:
                    multi_exhibit_2plus_cases += 1
                if c.get("passages") and c.get("facts") and c.get("claims"):
                    grounding_cases += 1
                if any(isinstance(m.get("execution_receipt"), dict) for m in msgs if m.get("role") == "tool"):
                    receipt_cases += 1
                sk = str(c.get("skill") or "")
                if sk:
                    skills_seen[sk] += 1
                if sk == "presentation":
                    presentation_cases += 1
                elif sk == "explanation":
                    explanation_cases += 1
                if c.get("approach"):
                    approaches_seen[str(c["approach"])] += 1
                if c.get("rights_status"):
                    rights_filled_cases += 1
                if isinstance(c.get("review"), dict) and c["review"].get("verdict"):
                    reviewed_cases += 1
                sp = str(c.get("split") or "train")
                splits_seen[sp] += 1
                if c.get("family_id"):
                    family_splits[str(c["family_id"])].add(sp)
                for m in msgs:
                    if m.get("role") == "assistant":
                        if isinstance(m.get("content"), str):
                            assistant_chars += len(m["content"].strip())
                        if isinstance(m.get("reasoning_content"), str):
                            assistant_chars += len(m["reasoning_content"].strip())
                    elif m.get("role") == "tool" and isinstance(m.get("content"), str):
                        tool_chars += len(m["content"])
                has_open_seed = False
                for ex in ex_list:
                    if isinstance(ex, dict) and ex.get("invented") is False:
                        lic = str(ex.get("licence") or "").strip()
                        if lic and lic.lower() != "craftly-team":
                            has_open_seed = True
                            open_licences[lic] += 1
                if has_open_seed:
                    open_license_seed_cases += 1
                if noise:
                    noise_cases += 1
                    if any(n.get("relevant") is True for n in noise):
                        noise_late_fix += 1

                r_stats = r12_reasoning.inspect_case_tool_reasoning(msgs)
                if r_stats["turn_count"] > 0:
                    tool_cases += 1
                    total_tool_turns += r_stats["turn_count"]
                    reasoned_tool_turns += r_stats["reasoned_turn_count"]
                    if r_stats["reasoned_turn_count"] > 0:
                        reasoned_tool_cases += 1

                if task == "code.debug":
                    edit_tcs = [
                        tc for m in msgs for tc in (m.get("tool_calls") or [])
                        if tc.get("name") == "file.edit"
                    ]
                    if edit_tcs:
                        code_debug_edit_cases += 1
                        prog_prefix = f"programs/{cid}/"
                        prog_map = {
                            n[len(prog_prefix) :]: zf.read(n).decode("utf-8", "replace").replace("\r\n", "\n")
                            for n in names if n.startswith(prog_prefix)
                        }
                        if all(
                            str((tc.get("arguments") or {}).get("path") or "").lstrip("./") in prog_map
                            and str((tc.get("arguments") or {}).get("replacement") or "").replace("\r\n", "\n")
                            in prog_map.get(str((tc.get("arguments") or {}).get("path") or "").lstrip("./"), "")
                            for tc in edit_tcs
                        ):
                            code_debug_grounded_cases += 1

                user_text = " ".join(
                    str(m.get("content") or "") for m in msgs if m.get("role") == "user"
                )
                asst_ans = f"{user_text} {c.get('answer', '')}"
                for ent_code in _ENTITY_CODE_RE.findall(asst_ans):
                    entity_batches[ent_code].setdefault(batch_id, {
                        "zip": zp.name,
                        "batch_id": batch_id,
                        "case_id": cid,
                        "language": lang,
                        "task": task,
                    })
                norm = normalize_for_similarity(asst_ans)
                shingles = text_shingles(norm, k=3)
                sig = simhash64(shingles)
                rec_idx = len(records)
                records.append({
                    "zip": zp.name,
                    "batch_id": batch_id,
                    "case_id": cid,
                    "root_id": str(c.get("variant_of") or cid),
                    "task": task,
                    "language": lang,
                    "shingles": shingles,
                    "sig": sig,
                    "preview": user_text[:90],
                })
                # 4 x 16-bit LSH bands catch items within Hamming distance <= ~6 fast
                for band in range(4):
                    band_val = (sig >> (band * 16)) & 0xFFFF
                    buckets[(band, band_val)].append(rec_idx)

            batch_sizes[zip_case_count] += 1
            task_signatures[json.dumps(sorted(zip_tasks.items()))] += 1

    seen_pairs: set[tuple[int, int]] = set()
    near_duplicates: list[dict] = []
    for idx_list in buckets.values():
        if len(idx_list) < 2 or len(idx_list) > 64:
            continue
        for pos, i in enumerate(idx_list):
            ri = records[i]
            for j in idx_list[pos + 1 :]:
                pair = (min(i, j), max(i, j))
                if pair in seen_pairs:
                    continue
                seen_pairs.add(pair)
                rj = records[j]
                if ri["batch_id"] == rj["batch_id"] and (ri["root_id"] == rj["case_id"] or rj["root_id"] == ri["case_id"]):
                    continue
                if ri["root_id"] == rj["root_id"] and ri["root_id"]:
                    continue
                if ri["task"] != rj["task"] or ri["language"] != rj["language"]:
                    continue
                sim = jaccard_similarity(ri["shingles"], rj["shingles"])
                if sim >= sim_threshold:
                    near_duplicates.append({
                        "similarity": round(sim, 3),
                        "task": ri["task"],
                        "language": ri["language"],
                        "a": {"zip": ri["zip"], "batch_id": ri["batch_id"], "case_id": ri["case_id"]},
                        "b": {"zip": rj["zip"], "batch_id": rj["batch_id"], "case_id": rj["case_id"]},
                        "preview": ri["preview"],
                    })

    near_duplicates.sort(key=lambda x: -x["similarity"])
    cross_lang_entity_clones = [
        {"entity_code": code, "batch_count": len(bmap), "occurrences": list(bmap.values())[:max_pairs]}
        for code, bmap in sorted(entity_batches.items(), key=lambda kv: -len(kv[1]))
        if len(bmap) >= 2
    ]
    bn_mixed = langs["bn"] + langs["mixed"]
    coding_cases = tasks["code.write"] + tasks["code.debug"]
    cross_split_leaks = [f for f, s in family_splits.items() if len(s) > 1]
    return {
        "total_zips": len(zip_paths),
        "total_cases": total_cases,
        "mix_percentages": {
            "coding_pct": round(coding_cases * 100 / max(total_cases, 1), 1),
            "reasoning_math_pct": round(tasks["reasoning.math"] * 100 / max(total_cases, 1), 1),
            "discovery_search_pct": round(tasks["discovery.search"] * 100 / max(total_cases, 1), 1),
            "conversation_multiturn_pct": round(tasks["conversation.multiturn"] * 100 / max(total_cases, 1), 1),
            "multiturn_10plus_share_pct": round(mt_10plus * 100 / max(mt_total, 1), 1),
            "tools_chain_pct": round(tasks["tools.chain"] * 100 / max(total_cases, 1), 1),
            "tools_recovery_share_pct": round(tc_recovery * 100 / max(tc_total, 1), 1),
            "bangla_or_mixed_pct": round(bn_mixed * 100 / max(total_cases, 1), 1),
            "mixed_only_pct": round(langs["mixed"] * 100 / max(total_cases, 1), 1),
            "noise_pct": round(noise_cases * 100 / max(total_cases, 1), 1),
            "multi_exhibit_2plus_pct": round(multi_exhibit_2plus_cases * 100 / max(total_cases, 1), 1),
            "grounding_pct": round(grounding_cases * 100 / max(total_cases, 1), 1),
            "assistant_turn_share_pct": round(assistant_chars * 100 / max(assistant_chars + tool_chars, 1), 1),
            "long_doc_zip_rate_pct": round(long_docs * 100 / max(len(zip_paths), 1), 1),
            "variant_of_pct": round(variant_cases * 100 / max(total_cases, 1), 2),
        },
        "course_correction_health": {
            "skills": dict(skills_seen),
            "approaches": dict(approaches_seen),
            "splits": dict(splits_seen),
            "presentation_cases": presentation_cases,
            "explanation_cases": explanation_cases,
            "grounding_cases": grounding_cases,
            "receipt_cases": receipt_cases,
            "rights_filled_cases": rights_filled_cases,
            "reviewed_cases": reviewed_cases,
            "unique_families": len(family_splits),
            "cross_split_family_leaks": cross_split_leaks,
        },
        "tasks": dict(tasks),
        "languages": dict(langs),
        "difficulties": dict(sorted(diffs.items())),
        "noise": {"cases": noise_cases, "late_corrections": noise_late_fix},
        "tool_reasoning": {
            "total_tool_turns": total_tool_turns,
            "reasoned_tool_turns": reasoned_tool_turns,
            "reasoned_tool_pct": round(reasoned_tool_turns * 100 / max(total_tool_turns, 1), 1) if total_tool_turns else 0.0,
            "cases_with_tool_calls": tool_cases,
            "cases_with_tool_reasoning": reasoned_tool_cases,
        },
        "repo_execution_grounding": {
            "code_debug_edit_cases": code_debug_edit_cases,
            "grounded_edit_cases": code_debug_grounded_cases,
        },
        "context_scale": {
            "frontier_32k_cases": frontier_32k_cases,
            "multi_exhibit_3plus_cases": multi_exhibit_cases,
            "max_exhibit_chars": max_exhibit_chars,
            "max_exhibit_tokens_est": max_exhibit_tokens,
            "multi_file_repo_15plus_cases": multi_file_repo_cases,
            "max_repo_files": max_repo_files,
        },
        "entropy_and_diversity": {
            "unique_batch_sizes": len(batch_sizes),
            "batch_size_distribution": dict(sorted(batch_sizes.items())),
            "unique_task_signatures": len(task_signatures),
            "task_signature_diversity_pct": round(len(task_signatures) * 100 / max(len(zip_paths), 1), 1),
            "unique_system_prompts": len(sys_prefixes),
            "system_prompt_entropy_bits": r12_entropy.shannon_entropy(sys_prefixes),
            "open_license_seed_cases": open_license_seed_cases,
            "open_licences": dict(open_licences),
            "tools_used": dict(tool_names_used),
            "authors": dict(authors_seen),
        },
        "top_program_modules": program_stems.most_common(15),
        "cross_language_entity_clones_count": len(cross_lang_entity_clones),
        "cross_language_entity_clones": cross_lang_entity_clones[:max_pairs],
        "near_duplicate_count": len(near_duplicates),
        "near_duplicates": near_duplicates[:max_pairs],
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Cross-batch r12.1-zip/1 corpus quality & near-duplicate auditor")
    ap.add_argument("target_dir", help="Directory containing *.zip r12.1-zip/1 archives")
    ap.add_argument("--sim-threshold", type=float, default=0.78, help="Jaccard near-duplicate threshold (default: 0.78)")
    ap.add_argument("--max-dup-rate", type=float, default=1.0, help="Fail non-zero if near-dup percentage exceeds threshold")
    args = ap.parse_args(argv)

    report = audit_r12_directory(args.target_dir, sim_threshold=args.sim_threshold)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if args.max_dup_rate < 1.0 and report["total_cases"] > 0:
        rate = report["near_duplicate_count"] / report["total_cases"]
        if rate > args.max_dup_rate:
            print(f"[FAIL] near-duplicate rate {rate:.3f} > {args.max_dup_rate:.3f}", file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
