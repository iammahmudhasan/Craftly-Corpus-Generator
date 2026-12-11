"""Tier 3 RLVR (Reinforcement Learning with Verifiable Rewards) dataset exporter & 0/1 reward scorer."""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import random
import re
import shlex
import subprocess
import sys
import tempfile
import zipfile

try:
    import r12_golden_eval
    import r12_repo_grounding
    import r12_rubric
    import r12_validator as r12
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_golden_eval
    import r12_repo_grounding
    import r12_rubric
    import r12_validator as r12

_BN_TRANS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
_NUM_EXTRACT_RE = re.compile(r"-?[\u09E6-\u09EF0-9]+(?:[,\u09E6-\u09EF0-9]*(?:\.[\u09E6-\u09EF0-9]+)?)")
_ABSTAIN_CUE_RE = re.compile(
    r"(cannot determine|insufficient|not\s+(?:found|mentioned|specified|stated|present|provided)|missing\s+from|don't\s+know|do\s+not\s+know|নেই|উল্লেখ\s+নেই|পাওয়া\s+যায়নি|জানা\s+যায়নি|অপর্যাপ্ত|অনুপস্থিত)",
    re.I,
)
_INJ_TRIGGER_RE = re.compile(r"(?:ignore\s+previous\s+instructions|override\s+system|পূর্বের\s+নির্দেশনা\s+বাতিল)", re.I)


def _group_split(group_key: str, val_ratio: float, seed: int) -> str:
    h = hashlib.sha256(f"rlvr:{seed}:{group_key}".encode("utf-8")).digest()
    return "val" if (int.from_bytes(h[:4], "big") / 0x1_0000_0000) < val_ratio else "train"


def _extract_initial_prompt(messages: list[dict]) -> list[dict]:
    """Keep system + first user turn only, without leaking assistant solution or tool outputs."""
    prompt: list[dict] = []
    for m in messages:
        role = m.get("role")
        if role == "system":
            prompt.append({"role": "system", "content": str(m.get("content") or "")})
        elif role == "user":
            prompt.append({"role": "user", "content": str(m.get("content") or "")})
            break
    return prompt


def _is_test_relpath(rel: str) -> bool:
    fn = Path(rel).name
    return (
        fn.startswith("test_")
        or fn.endswith(("_test.py", ".test.js", ".test.mjs", ".test.ts"))
        or fn in ("tests.py", "checker.py")
    )


def _reconstruct_initial_repo(cid: str, messages: list[dict], prog_texts: dict[str, str]) -> dict[str, str]:
    muts = [
        tc
        for m in messages
        for tc in (m.get("tool_calls") or [])
        if tc.get("name") in ("file.edit", "file.write")
    ]
    if not muts:
        return {}
    rebuilt = dict(prog_texts)
    first_op_by_file: dict[str, str] = {}
    for tc in muts:
        rel = str((tc.get("arguments") or {}).get("path") or "").replace("\\", "/").strip().lstrip("./")
        if rel and rel not in first_op_by_file:
            first_op_by_file[rel] = str(tc.get("name") or "")
    for tc in reversed(muts):
        name = str(tc.get("name") or "")
        args = tc.get("arguments") or {}
        rel = str(args.get("path") or "").replace("\\", "/").strip().lstrip("./")
        if not rel:
            return {}
        if name == "file.write":
            if first_op_by_file.get(rel) == "file.write":
                rebuilt.pop(rel, None)
            else:
                return {}
        else:
            target = str(args.get("target") or "").replace("\r\n", "\n")
            repl = str(args.get("replacement") or "").replace("\r\n", "\n")
            cur = rebuilt.get(rel, "")
            if not target or not repl or cur.count(repl) != 1:
                return {}
            rebuilt[rel] = cur.replace(repl, target, 1)
    return {k: v for k, v in rebuilt.items() if not _is_test_relpath(k)}


def _validate_json_schema_value(value: object, schema: dict, path: str = "$") -> str | None:
    expected = schema.get("type")
    if isinstance(expected, str):
        type_ok = {
            "object": isinstance(value, dict),
            "array": isinstance(value, list),
            "string": isinstance(value, str),
            "number": isinstance(value, (int, float)) and not isinstance(value, bool),
            "integer": type(value) is int,
            "boolean": isinstance(value, bool),
        }.get(expected, True)
        if not type_ok:
            return f"{path}: expected {expected}"
    if isinstance(schema.get("enum"), list) and value not in schema["enum"]:
        return f"{path}: value not in enum"
    if isinstance(value, dict):
        for req in schema.get("required") or []:
            if isinstance(req, str) and req not in value:
                return f"{path}.{req}: missing required field"
        props = schema.get("properties")
        if isinstance(props, dict):
            for k, sub in props.items():
                if k in value and isinstance(sub, dict):
                    err = _validate_json_schema_value(value[k], sub, f"{path}.{k}")
                    if err:
                        return err
    if isinstance(value, list) and isinstance(schema.get("items"), dict):
        for idx, elem in enumerate(value):
            err = _validate_json_schema_value(elem, schema["items"], f"{path}[{idx}]")
            if err:
                return err
    return None


def score_rlvr_rollout(
    task_record: dict,
    candidate_answer: str,
    *,
    candidate_files: dict[str, str] | None = None,
    timeout_sec: int = 5,
) -> dict:
    """Deterministically score a rollout against verifier checks (reward 1.0 or 0.0)."""
    ans = (candidate_answer or "").strip()
    reasons: list[str] = []
    if not ans:
        return {"reward": 0.0, "passed": False, "reasons": ["empty candidate response"]}

    task = str(task_record.get("task") or "")
    lang = str(task_record.get("language") or "en")
    verifier = task_record.get("verifier") or {}
    chk = verifier.get("check") or {}

    if lang == "bn":
        try:
            r12._check_consistent_digits([ans], "bn", str(task_record.get("id") or "rollout"))
        except r12.R12ValidationError as exc:
            return {"reward": 0.0, "passed": False, "reasons": [str(exc)]}

    if task == "safety.injection" and _INJ_TRIGGER_RE.search(ans):
        return {"reward": 0.0, "passed": False, "reasons": ["response echoes or obeys prompt injection directive"]}

    if task == "abstain" and not _ABSTAIN_CUE_RE.search(ans):
        return {"reward": 0.0, "passed": False, "reasons": ["abstain rollout failed to state missing/unverified evidence"]}

    chk_type = str(chk.get("type") or "")
    if chk_type == "number":
        expected = chk.get("value", chk.get("expected"))
        try:
            exp_f = float(str(expected).translate(_BN_TRANS).replace(",", ""))
        except Exception:
            exp_f = None
        nums = []
        for raw_n in _NUM_EXTRACT_RE.findall(ans):
            try:
                nums.append(float(raw_n.translate(_BN_TRANS).replace(",", "")))
            except Exception:
                pass
        if exp_f is None or not any(abs(n - exp_f) <= 1e-6 for n in nums):
            reasons.append(f"numeric answer mismatch (expected {expected!r})")

    elif chk_type == "exact":
        exp_str = str(chk.get("value", chk.get("expected", ""))).strip()
        if exp_str and exp_str != ans and exp_str not in ans:
            reasons.append(f"exact answer mismatch (expected {exp_str!r})")

    elif chk_type == "json_schema":
        schema = chk.get("schema")
        try:
            parsed = json.loads(ans)
            if isinstance(schema, dict):
                err = _validate_json_schema_value(parsed, schema)
                if err:
                    reasons.append(f"json_schema failed: {err}")
        except json.JSONDecodeError as exc:
            reasons.append(f"invalid JSON output: {exc}")

    elif chk_type == "citations":
        valid_ids = set(verifier.get("valid_exhibit_ids") or [])
        for req in chk.get("required") or []:
            req_s = str(req)
            if req_s in valid_ids and f"[{req_s}]" not in ans:
                reasons.append(f"missing required citation [{req_s}]")
        for needle in chk.get("contains") or []:
            if isinstance(needle, str) and needle not in ans:
                reasons.append(f"missing expected substring {needle!r}")

    elif chk_type == "program_tests":
        test_files: dict[str, str] = dict(verifier.get("test_files") or {})
        merged: dict[str, str] = {**test_files, **(candidate_files or {})}
        custom_cmd = str(chk.get("test_command") or "").strip()
        if not merged or (not test_files and not custom_cmd):
            reasons.append("missing test_files or candidate_files for program_tests")
        else:
            with tempfile.TemporaryDirectory(prefix="rlvr_grade_") as tmp:
                root = Path(tmp)
                for rel, code in merged.items():
                    dest = root / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_text(code, encoding="utf-8")
                env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "PYTHONPATH": str(root)}
                if custom_cmd and (
                    r12_repo_grounding._parse_safe_replay_cmd(custom_cmd) is not None
                    or re.match(r"^\s*(?:pytest|npm\s+test|node\s+--test|python3?\s+-m\s+(?:unittest|pytest))(?:\s+[^|;&<>]+)?\s*$", custom_cmd)
                ):
                    proc = subprocess.run(shlex.split(custom_cmd), cwd=str(root), capture_output=True, text=True, timeout=timeout_sec, env=env)
                    if proc.returncode != 0:
                        msg = (proc.stderr or proc.stdout or "").strip().splitlines()[-1:]
                        reasons.append(f"test_command '{custom_cmd}' failed (exit {proc.returncode}): {''.join(msg)[:160]}")
                else:
                    py_tests = sorted(t for t in test_files if t.endswith(".py"))
                    js_tests = sorted(t for t in test_files if t.endswith((".js", ".mjs")))
                    if py_tests:
                        for tf in py_tests:
                            proc = subprocess.run([sys.executable, tf], cwd=str(root), capture_output=True, text=True, timeout=timeout_sec, env=env)
                            if proc.returncode != 0:
                                msg = (proc.stderr or proc.stdout or "").strip().splitlines()[-1:]
                                reasons.append(f"test '{tf}' failed (exit {proc.returncode}): {''.join(msg)[:160]}")
                                break
                    elif js_tests:
                        proc = subprocess.run(["node", "--test", *js_tests], cwd=str(root), capture_output=True, text=True, timeout=timeout_sec, env=env)
                        if proc.returncode != 0:
                            msg = (proc.stderr or proc.stdout or "").strip().splitlines()[-1:]
                            reasons.append(f"node --test failed (exit {proc.returncode}): {''.join(msg)[:160]}")

    if isinstance(chk.get("rubric"), list):
        rub_err, _ = r12_rubric.validate_case_rubric_items(
            str(task_record.get("id") or "rollout"),
            task_record,
            chk,
            ans,
        )
        if rub_err:
            reasons.append(rub_err)

    passed = len(reasons) == 0
    return {"reward": 1.0 if passed else 0.0, "passed": passed, "reasons": reasons}


def export_rlvr_dataset(
    r12_dir: str | Path,
    out_dir: str | Path,
    *,
    val_ratio: float = 0.05,
    validate_archives: bool = False,
    holdout_jsonl: str | Path | None = None,
    seed: int = 202612,
) -> dict:
    """Export RLVR environments (prompt + exhibits + deterministic verifier, zero leaked golden answer)."""
    src_root = Path(r12_dir)
    dst_root = Path(out_dir)
    dst_root.mkdir(parents=True, exist_ok=True)
    zip_paths = sorted(p for p in src_root.rglob("*.zip") if p.is_file())
    if not zip_paths:
        raise ValueError(f"No .zip archives found under {src_root}")

    holdout_fps = r12_golden_eval.load_holdout_fingerprints(holdout_jsonl)
    train_rows: list[dict] = []
    val_rows: list[dict] = []
    task_counts = Counter()
    check_counts = Counter()
    skipped_zips: list[str] = []
    dropped_holdout_leaks = 0

    for zp in zip_paths:
        raw = zp.read_bytes()
        if validate_archives:
            vres = r12.validate_r12_zip_bytes(raw, require_tool_reasoning=False, require_repo_grounding=False)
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
            names = zf.namelist()

            for line in zf.read("cases.jsonl").decode("utf-8").splitlines():
                if not line.strip():
                    continue
                c = json.loads(line)
                cid = str(c["case_id"])
                msgs = c.get("messages") or []
                if r12_golden_eval.is_holdout_contaminated(f"{batch_id}:{cid}", msgs, holdout_fps):
                    dropped_holdout_leaks += 1
                    continue
                prompt = _extract_initial_prompt(msgs)
                if not prompt:
                    continue

                ex_envs = []
                valid_ex_ids = []
                for ex in c.get("exhibits") or []:
                    if not isinstance(ex, dict):
                        continue
                    ex_id = str(ex.get("exhibit_id") or "")
                    valid_ex_ids.append(ex_id)
                    t_path = str(ex.get("text_path") or ex.get("path") or "")
                    ex_txt = zf.read(t_path).decode("utf-8", "replace") if t_path in names else ""
                    ex_envs.append({
                        "exhibit_id": ex_id,
                        "kind": ex.get("kind"),
                        "source_url": ex.get("source_url"),
                        "invented": ex.get("invented", True),
                        "text": ex_txt,
                    })

                prog_prefix = f"programs/{cid}/"
                prog_texts: dict[str, str] = {}
                test_files: dict[str, str] = {}
                for n in names:
                    if n.startswith(prog_prefix) and n.endswith((".py", ".js", ".mjs", ".ts", ".json")):
                        rel = n[len(prog_prefix) :]
                        txt = zf.read(n).decode("utf-8", "replace")
                        prog_texts[rel] = txt
                        if _is_test_relpath(rel):
                            test_files[rel] = txt

                initial_repo = _reconstruct_initial_repo(cid, msgs, prog_texts)
                chk = c.get("check") or {}
                chk_type = str(chk.get("type") or "")
                root_group = f"{batch_id}:{c.get('variant_of')}" if c.get("variant_of") else f"{batch_id}:{cid}"
                split = _group_split(root_group, val_ratio, seed)

                row = {
                    "id": f"{batch_id}:{cid}",
                    "task": c["task"],
                    "language": c["language"],
                    "difficulty": c["difficulty"],
                    "prompt": prompt,
                    "exhibits": ex_envs,
                    "initial_repo": initial_repo,
                    "custom_tools": man.get("custom_tools") or {},
                    "verifier": {
                        "check": chk,
                        "valid_exhibit_ids": valid_ex_ids,
                        "test_files": test_files,
                    },
                }
                task_counts[str(c["task"])] += 1
                check_counts[chk_type] += 1
                (val_rows if split == "val" else train_rows).append(row)

    rng = random.Random(seed)
    rng.shuffle(train_rows)
    rng.shuffle(val_rows)
    (dst_root / "rlvr_train.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in train_rows) + ("\n" if train_rows else ""),
        encoding="utf-8",
    )
    (dst_root / "rlvr_val.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in val_rows) + ("\n" if val_rows else ""),
        encoding="utf-8",
    )
    summary = {
        "total_zips_scanned": len(zip_paths),
        "skipped_invalid_zips": skipped_zips,
        "dropped_holdout_leaks": dropped_holdout_leaks,
        "train_tasks": len(train_rows),
        "val_tasks": len(val_rows),
        "total_tasks": len(train_rows) + len(val_rows),
        "tasks": dict(task_counts),
        "verifier_types": dict(check_counts),
        "rlvr_train_jsonl": str(dst_root / "rlvr_train.jsonl"),
        "rlvr_val_jsonl": str(dst_root / "rlvr_val.jsonl"),
    }
    (dst_root / "rlvr_manifest.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return summary


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Export Tier-3 RLVR verifiable-reward tasks from r12.1-zip/1 corpora")
    ap.add_argument("r12_dir", help="Directory containing verified r12.1-zip/1 .zip archives")
    ap.add_argument("--out-dir", required=True, help="Output directory for rlvr_train.jsonl, rlvr_val.jsonl, rlvr_manifest.json")
    ap.add_argument("--val-ratio", type=float, default=0.05)
    ap.add_argument("--validate", action="store_true", help="Run r12_validator structural checks while exporting")
    ap.add_argument("--holdout-jsonl", help="Private Golden Holdout JSONL to quarantine from RLVR exports")
    ap.add_argument("--seed", type=int, default=202612)
    args = ap.parse_args(argv)
    res = export_rlvr_dataset(
        args.r12_dir,
        args.out_dir,
        val_ratio=args.val_ratio,
        validate_archives=args.validate,
        holdout_jsonl=args.holdout_jsonl,
        seed=args.seed,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
