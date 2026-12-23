"""Shared library/ store, retrieval spans, and Astra A/B/C verification helpers for r12.1-zip/1."""
from __future__ import annotations

from datetime import datetime
import hashlib
import json
from pathlib import Path
import re

import r12_anti_repetition

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$")
SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
SHA256_RE = re.compile(r"^[a-f0-9]{64}$")
BENCHMARK_RE = re.compile(r"\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b", re.IGNORECASE)
AI_AUTHOR_RE = re.compile(r"\b(?:gemini|gmni|claude|chat\s*gpt|gpt-\d[\w.-]*|openai|anthropic|astra|deepseek|llama-\d)\b", re.I)
# A page at a real address: its own words, tables and repeated lines are not the author's.
REAL_PAGE_RE = re.compile(r"^https?://(?!(?:[^/]*\.)?example(?:\.(?:com|org|net))?(?:[:/]|$))", re.I)
PROPOSAL_MODES = frozenset({"direct", "neutral_expansion"})


def _parse_iso_ts(raw: str) -> float | None:
    try:
        s = raw.strip().replace(" ", "T")
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return datetime.fromisoformat(s).timestamp()
    except ValueError:
        return None


def _is_non_empty_scope(val: object) -> bool:
    if isinstance(val, str):
        return bool(val.strip())
    if isinstance(val, list):
        return bool(val) and all(isinstance(x, str) and bool(x.strip()) for x in val)
    return False


def validate_library_archive_store(
    members: dict[str, bytes],
    *,
    text_exts: set[str],
    check_no_padding,
    check_pii,
) -> dict:
    """Parse and validate shared `library/` index/documents and optional `scorer_only.jsonl`."""
    docs_by_id: dict[str, dict] = {}
    doc_texts: dict[str, str] = {}
    doc_bytes: dict[str, bytes] = {}
    scorer_by_cid: dict[str, dict] = {}

    has_lib = any(p.startswith("library/") for p in members)
    lib_idx = "library/index.json" if "library/index.json" in members else ("library/manifest.json" if "library/manifest.json" in members else None)
    if has_lib and not lib_idx:
        raise ValueError("library/ folder requires library/index.json metadata index")

    if lib_idx:
        raw_txt = members[lib_idx].decode("utf-8", errors="strict").lstrip("\ufeff")
        parsed = json.loads(raw_txt)
        raw_docs = parsed if isinstance(parsed, list) else (parsed.get("documents") or parsed.get("docs") if isinstance(parsed, dict) else None)
        if not isinstance(raw_docs, list):
            raise ValueError(f"{lib_idx}: expected documents[] array")
        for i, d in enumerate(raw_docs):
            if not isinstance(d, dict):
                raise ValueError(f"{lib_idx}: documents[{i}] must be an object")
            doc_id = str(d.get("doc_id") or "").strip()
            version = str(d.get("version") or "").strip()
            doc_path = str(d.get("path") or "").strip()
            if not SAFE_ID_RE.fullmatch(doc_id):
                raise ValueError(f"{lib_idx}: documents[{i}] invalid doc_id")
            if doc_id in docs_by_id:
                raise ValueError(f"{lib_idx}: duplicate doc_id '{doc_id}'")
            if not version:
                raise ValueError(f"{lib_idx}: doc '{doc_id}' missing version")
            if not doc_path.startswith("library/") or doc_path not in members:
                raise ValueError(f"{lib_idx}: doc '{doc_id}' missing file at '{doc_path}'")
            raw_b = members[doc_path]
            if d.get("sha256") is not None:
                exp_sha = str(d["sha256"]).lower()
                if not SHA256_RE.fullmatch(exp_sha) or hashlib.sha256(raw_b).hexdigest() != exp_sha:
                    raise ValueError(f"{lib_idx}: doc '{doc_id}' sha256 mismatch")
            issued_at = str(d.get("issued_at") or "").strip()
            first_pub = str(d.get("first_public_at") or "").strip()
            eff_from = str(d.get("effective_from") or "").strip()
            eff_to = d.get("effective_to")
            if not ISO_DATE_RE.fullmatch(issued_at) or not ISO_DATE_RE.fullmatch(first_pub) or not ISO_DATE_RE.fullmatch(eff_from):
                raise ValueError(f"{lib_idx}: doc '{doc_id}' requires ISO issued_at, first_public_at, and effective_from")
            if eff_to is not None and str(eff_to).strip() and not ISO_DATE_RE.fullmatch(str(eff_to).strip()):
                raise ValueError(f"{lib_idx}: doc '{doc_id}' invalid effective_to date")
            author = str(d.get("author") or d.get("publisher") or "").strip()
            if not author or AI_AUTHOR_RE.search(author):
                raise ValueError(f"{lib_idx}: doc '{doc_id}' requires named human author/publisher")
            licence = str(d.get("licence") or "").strip()
            src_url = str(d.get("source_url") or "").strip()
            if not licence or not src_url or BENCHMARK_RE.search(src_url) or BENCHMARK_RE.search(licence):
                raise ValueError(f"{lib_idx}: doc '{doc_id}' requires valid source_url and licence")
            scope_raw = d.get("effective_scope", d.get("scope"))
            if scope_raw is not None and not _is_non_empty_scope(scope_raw):
                raise ValueError(f"{lib_idx}: doc '{doc_id}' invalid scope")

            doc_bytes[doc_id] = raw_b
            ext = Path(doc_path).suffix.lower()
            if ext in text_exts:
                txt = raw_b.decode("utf-8", errors="strict")
                if txt.startswith("\ufeff") or "\r" in txt:
                    raise ValueError(f"{doc_path}: library document must be UTF-8 LF without BOM")
                real_page = bool(REAL_PAGE_RE.match(src_url))
                if not real_page and AI_AUTHOR_RE.search(txt):
                    raise ValueError(f"{doc_path}: library document must not contain AI model/vendor attributions")
                if not real_page:
                    check_no_padding(txt, doc_path)
                check_pii(txt, doc_path)
                rep_err = r12_anti_repetition.check_anti_repetition_exhibit("library", doc_id, txt, ext, real_page=real_page)
                if rep_err:
                    raise ValueError(rep_err)
                doc_texts[doc_id] = txt

            docs_by_id[doc_id] = d

    for m_path, m_bytes in members.items():
        if m_path == "scorer_only.jsonl" or (m_path.startswith("scorer/") and m_path.endswith(".jsonl")):
            for ln in m_bytes.decode("utf-8", errors="strict").splitlines():
                if not ln.strip():
                    continue
                rec = json.loads(ln)
                cid = str((rec or {}).get("case_id") or "").strip() if isinstance(rec, dict) else ""
                if not SAFE_ID_RE.fullmatch(cid):
                    raise ValueError(f"{m_path}: missing valid case_id")
                scorer_by_cid[cid] = rec

    return {
        "docs_by_id": docs_by_id,
        "doc_texts": doc_texts,
        "doc_bytes": doc_bytes,
        "scorer_by_cid": scorer_by_cid,
    }


def validate_case_astra_and_library(
    cid: str,
    task: str,
    case: dict,
    members: dict[str, bytes],
    exhibit_texts: dict[str, str],
    lib_store: dict,
) -> None:
    """Validate Astra A/B/C fields, byte_start/byte_end UTF-8 spans, and library_refs on a case."""
    if "capture_date" in case or "question_published_at" in case:
        cap = str(case.get("capture_date") or "").strip()
        pub = str(case.get("question_published_at") or "").strip()
        if not ISO_DATE_RE.fullmatch(cap) or not ISO_DATE_RE.fullmatch(pub):
            raise ValueError(f"Case {cid}: capture_date and question_published_at must both be valid ISO dates")
        cap_ts, pub_ts = _parse_iso_ts(cap), _parse_iso_ts(pub)
        if cap_ts is None or pub_ts is None or pub_ts <= cap_ts:
            raise ValueError(f"Case {cid}: question_published_at ({pub}) must be strictly after capture_date ({cap})")

    if "seen_anywhere" in case and case["seen_anywhere"] is not None and not isinstance(case["seen_anywhere"], bool):
        raise ValueError(f"Case {cid}: seen_anywhere must be boolean")
    if case.get("effective_scope") is not None and not _is_non_empty_scope(case.get("effective_scope")):
        raise ValueError(f"Case {cid}: effective_scope must be non-empty string or list")

    if "library_refs" in case and case["library_refs"] is not None:
        refs = case["library_refs"]
        if not isinstance(refs, list):
            raise ValueError(f"Case {cid}: library_refs must be a list")
        for i, ref in enumerate(refs):
            doc_id = ref.strip() if isinstance(ref, str) else str((ref or {}).get("doc_id") or "").strip()
            if not doc_id or doc_id not in lib_store["docs_by_id"]:
                raise ValueError(f"Case {cid}: library_refs[{i}] references unknown doc_id '{doc_id}'")

    for span_key in ("passages", "citations", "noise"):
        for i, sp in enumerate(case.get(span_key) or []):
            if not isinstance(sp, dict):
                continue
            if "byte_start" in sp or "byte_end" in sp:
                bs, be = sp.get("byte_start"), sp.get("byte_end")
                if type(bs) is not int or type(be) is not int or bs < 0 or be <= bs:
                    raise ValueError(f"Case {cid}: {span_key}[{i}] invalid byte_start/byte_end")
                ref_id = str(sp.get("doc_id") or sp.get("exhibit_id") or "").strip()
                raw_b = lib_store["doc_bytes"].get(ref_id)
                if raw_b is None:
                    ex_txt = lib_store["doc_texts"].get(ref_id) or exhibit_texts.get(ref_id)
                    if ex_txt is None:
                        raise ValueError(f"Case {cid}: {span_key}[{i}] unknown byte-offset source '{ref_id}'")
                    raw_b = ex_txt.encode("utf-8")
                if be > len(raw_b):
                    raise ValueError(f"Case {cid}: {span_key}[{i}] byte_end exceeds source bytes")
                try:
                    if raw_b[bs:be].decode("utf-8", errors="strict") != sp.get("quote"):
                        raise ValueError(f"Case {cid}: {span_key}[{i}] UTF-8 byte slice [{bs}:{be}] does not match quote")
                except UnicodeDecodeError as exc:
                    raise ValueError(f"Case {cid}: {span_key}[{i}] byte_start/byte_end splits UTF-8 character") from exc

    if task == "discovery.search":
        checker_path = str(case.get("checker") or "").strip()
        if case.get("checker_hash") is not None:
            ch = str(case["checker_hash"]).lower()
            ch_b = members.get(checker_path)
            if not SHA256_RE.fullmatch(ch) or ch_b is None or hashlib.sha256(ch_b).hexdigest() != ch:
                raise ValueError(f"Case {cid}: checker_hash mismatch for {checker_path}")
        for i, att in enumerate(case.get("attempts") or []):
            pm = att.get("proposal_mode")
            if pm is not None and pm not in PROPOSAL_MODES:
                raise ValueError(f"Case {cid}: attempts[{i}].proposal_mode must be 'direct' or 'neutral_expansion'")
