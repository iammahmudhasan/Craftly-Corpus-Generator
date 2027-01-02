"""Batch gate for r12.1-zip/1 archives: the check before every upload (CORPUS-NOTE-20DEC-NIGHT §10).

    python3 -I static-suite/r12_batch_gate.py <folder|zip>... [--report report.json]
        [--fixlist DIR] [--prior-hashes FILE] [--write-hashes FILE] [--no-programs | --trust-programs]
        [--review-sample DIR] [--review-sheet review-sheet.csv]

Reads every archive, measures the batch against the scorecard targets and exits 1
when a hard rule fails: a quote absent from its cited exhibit, a repeat (against
--prior-hashes, the server's case hashes from `craftly.mjs --case-hashes`), a validator
error, a template or a four-word opening above 2%, long-document evidence out of balance,
refusals away from about 15% or one that did not search first, text hygiene, a sealed
question that is malformed or overlaps training, or no passing human review sheet.
--review-sample writes the blind 200-case sample and its sheet; --review-sheet checks the
filled sheet. The other targets are reported as pass / below target so the batch can be
steered. --fixlist writes CSVs that name the exact cases.

The Python programs of a case run locked in: they see no file, process or network of this
computer. Where that is not possible (macOS, Windows) they are not run, and the gate says so;
--trust-programs runs them there too, for archives you made yourself (docs/decisions/0078).
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import pathlib
import re
import statistics
import sys
import zipfile
from collections import Counter, defaultdict

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

import r12_review_sheet  # noqa: E402
from r12_batch_pages import PageMeasures  # noqa: E402
from r12_case_hash import case_hash  # noqa: E402

UNQUOTABLE_EXTS = {".pdf", ".docx", ".xlsx"}
OWN_TEXT_ROLES = {"deliverable", "output"}
LONG_DOC_BYTES = 30 * 1024
THIN_ROW_TARGETS = {"tools.chain": 12.0, "research.web": 8.0, "documents.read": 8.0, "output.structured": 5.0}
PLACEHOLDER_URL_RE = re.compile(r"^https?://([a-z0-9-]+\.)*(example|example\.com|example\.org|invalid|test|localhost)(/|$)", re.I)
SEARCH_TOOL_RE = re.compile(r"(search|fetch)", re.I)
CITATION_RE = re.compile(r"\[[A-Za-z0-9_.:-]{1,40}\]")
BN_DIGIT_RE = re.compile(r"[০-৯]")
ASCII_NUMBER_RE = re.compile(r"(?<![A-Za-z_])\d+(?:[.,]\d+)?(?![A-Za-z_])")


def _pct(n: int, d: int) -> float:
    return round(100.0 * n / d, 2) if d else 0.0


def _p90(values: list[int]) -> int:
    if not values:
        return 0
    s = sorted(values)
    return s[min(len(s) - 1, int(round(0.9 * (len(s) - 1))))]


def _opening(messages: list) -> str:
    first = next((m.get("content") for m in messages if m.get("role") == "user"), "") or ""
    words = re.findall(r"[^\W\d_]+", str(first).lower())
    return " ".join(words[:4])


def _norm_text(text: str) -> str:
    return re.sub(r"\s+", " ", str(text).lower()).strip()


def _is_real_source(ex: dict) -> bool:
    url = str(ex.get("source_url") or "")
    return (
        ex.get("invented") is False
        and url.startswith(("http://", "https://"))
        and not PLACEHOLDER_URL_RE.match(url)
        and bool(ex.get("retrieved_at"))
        and bool(ex.get("licence"))
    )


def _mixed_digits(text: str) -> bool:
    """A message that writes numbers in both Bangla and English digits (years in a citation excepted)."""
    if not BN_DIGIT_RE.search(text):
        return False
    ascii_numbers = [n for n in ASCII_NUMBER_RE.findall(text) if not re.fullmatch(r"(19|20)\d\d", n)]
    return bool(ascii_numbers)


class Batch:
    def __init__(self, prior_hashes: set[str]):
        self.prior = prior_hashes
        self.seen_hashes: dict[str, str] = {}
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.c = Counter()
        self.templates = Counter()
        self.openings = Counter()
        self.tasks = Counter()
        self.languages = Counter()
        self.scripts = Counter()
        self.user_turns: list[int] = []
        self.tool_calls: list[int] = []
        self.final_lengths: list[int] = []
        self.answer_lengths: list[int] = []
        self.source_lengths: list[int] = []
        self.thirds = Counter()
        self.near: dict[str, str] = {}
        self.case_hashes: list[str] = []
        self.pages = PageMeasures()
        self.sample_entries: list[dict] = []
        self.review: dict | None = None

    def add_validator(self, archive: str, res: dict) -> None:
        self.c["archives"] += 1
        if not res.get("ok"):
            for d in res.get("defects") or []:
                self.c["validator_errors"] += 1
                self.rows["validator-errors"].append({"archive": archive, "error": str(d)[:600]})

    def add_archive(self, archive: str, zf: zipfile.ZipFile) -> None:
        names = set(zf.namelist())
        if not any(n.startswith("library/") for n in names):
            self.c["archives_without_library"] += 1
        raw_lines = [ln for ln in zf.read("cases.jsonl").decode("utf-8", "replace").splitlines() if ln.strip()]
        for line in raw_lines:
            try:
                case = json.loads(line)
            except ValueError:
                continue
            self.add_case(archive, zf, names, case, line)

    def _exhibit_text(self, zf: zipfile.ZipFile, names: set[str], path: str) -> str | None:
        if path not in names:
            return None
        try:
            return zf.read(path).decode("utf-8").lstrip("\ufeff").replace("\r\n", "\n")
        except UnicodeDecodeError:
            return None

    def add_case(self, archive: str, zf: zipfile.ZipFile, names: set[str], case: dict, line: str) -> None:
        cid = str(case.get("case_id") or "?")
        key = {"archive": archive, "case_id": cid}
        c = self.c
        c["cases"] += 1
        line_hash = hashlib.sha256(line.strip().encode("utf-8")).hexdigest()
        paths = {str(e.get("path")) for e in case.get("exhibits") or [] if isinstance(e, dict)} & names
        h = case_hash(case, {p: zf.read(p) for p in paths})
        self.case_hashes.append(h)
        if h in self.prior or line_hash in self.prior or h in self.seen_hashes:
            c["repeats"] += 1
            self.rows["repeats"].append({**key, "first_seen": self.seen_hashes.get(h, "earlier batch")})
        self.seen_hashes.setdefault(h, f"{archive}:{cid}")

        task = str(case.get("task") or "")
        messages = [m for m in case.get("messages") or [] if isinstance(m, dict)]
        self.tasks[task] += 1
        self.templates[str(case.get("template_id") or "")] += 1
        self.openings[_opening(messages)] += 1
        self.languages[str(case.get("language") or "")] += 1
        self.scripts[str(case.get("script") or "missing")] += 1
        if case.get("split") == "sealed":
            c["sealed"] += 1
        if str(case.get("variant_of") or "").strip():
            c["variant_of"] += 1
        if case.get("conflicts"):
            c["conflicts_filled"] += 1
        first_user = next((i for i, m in enumerate(messages) if m.get("role") == "user"), None)
        if first_user is not None and first_user + 1 < len(messages):
            reply = messages[first_user + 1]
            if reply.get("role") == "assistant" and not reply.get("tool_calls") and "?" in str(reply.get("content") or "")[-60:]:
                c["clarify"] += 1  # the first reply asks a question before doing anything
        self.answer_lengths.append(len(str(case.get("answer") or "")))

        self.user_turns.append(sum(1 for m in messages if m.get("role") == "user"))
        calls = [tc for m in messages if m.get("role") == "assistant" for tc in (m.get("tool_calls") or [])]
        self.tool_calls.append(len(calls))
        finals = [m for m in messages if m.get("role") == "assistant" and not m.get("tool_calls")]
        final = str(finals[-1].get("content") or "") if finals else ""
        self.final_lengths.append(len(final))
        if final and not CITATION_RE.search(final):
            c["final_without_citation"] += 1

        # Validator-style warnings the audit counted.
        if any(_mixed_digits(str(m.get("content") or "")) for m in messages if m.get("role") in ("user", "assistant")):
            c["warn_mixed_digits"] += 1
        bodies = [(m.get("role"), _norm_text(m.get("content") or "")) for m in messages if m.get("role") in ("user", "assistant") and m.get("content")]
        if len(bodies) != len(set(bodies)):
            c["warn_repeated_turn"] += 1
        sig = " | ".join(_norm_text(m.get("content") or "") for m in messages if m.get("role") == "user")
        if sig and sig in self.near:
            c["warn_near_duplicate"] += 1
            self.rows["near-duplicates"].append({**key, "same_as": self.near[sig]})
        self.near.setdefault(sig, f"{archive}:{cid}")

        refusal = task == "abstain" or case.get("approach") == "abstain"
        if refusal:
            c["refusals"] += 1
            if any(SEARCH_TOOL_RE.search(str(tc.get("name") or "")) for tc in calls):
                c["refusals_searched"] += 1  # reading the attached document is not a search
            else:
                self.rows["refusals-without-search"].append({**key, "template_id": case.get("template_id"), "language": case.get("language")})
            if case.get("refusal_kind") in ("entity_missing", "relation_missing"):
                c["refusals_with_kind"] += 1

        exhibits = {str(e.get("exhibit_id")): e for e in case.get("exhibits") or [] if isinstance(e, dict)}
        texts: dict[str, str | None] = {}
        for ex_id, ex in exhibits.items():
            texts[ex_id] = self._exhibit_text(zf, names, str(ex.get("path") or ""))
            if str(ex.get("role") or "").lower() not in OWN_TEXT_ROLES:
                c["source_exhibits"] += 1
                if _is_real_source(ex):
                    c["real_source_exhibits"] += 1
                if texts[ex_id] is not None:
                    self.source_lengths.append(len(texts[ex_id].encode("utf-8")))
        if task == "discovery.search":
            c["discovery"] += 1
            if any(_is_real_source(e) for e in exhibits.values()):
                c["discovery_real"] += 1

        span = case.get("answer_span")
        if isinstance(span, dict):
            c["answer_span"] += 1
            t = texts.get(str(span.get("exhibit_id")))
            ans = str(case.get("answer") or "").strip()
            if t and ans and t.count(ans) > 1:
                c["answer_span_duplicate"] += 1

        self._check_quotes(key, task, case, exhibits, texts)
        self._check_doc_reads(key, messages, calls, texts)
        self.pages.add_case(key, case, messages, calls, exhibits, texts, sig)
        first_q = next((str(m.get("content") or "") for m in messages if m.get("role") == "user"), "")
        self.sample_entries.append({
            **key, "hash": h, "group": r12_review_sheet.group_of(case), "question": first_q, "final": final,
            "answer": str(case.get("answer") or ""), "refusal": refusal,
            "quotes": " | ".join(f"[{p.get('exhibit_id')}] {p.get('quote')}" for p in case.get("passages") or [] if isinstance(p, dict)),
            "exhibits": [{"exhibit_id": i, "path": str(e.get("path") or "")} for i, e in exhibits.items() if str(e.get("role") or "").lower() not in OWN_TEXT_ROLES],
        })

    def _check_quotes(self, key: dict, task: str, case: dict, exhibits: dict, texts: dict) -> None:
        c = self.c
        broken_here = 0
        for lst in ("passages", "citations", "noise"):
            for i, item in enumerate(case.get(lst) or []):
                if not isinstance(item, dict):
                    continue
                c["quotes"] += 1
                if task == "documents.create":
                    c["quotes_doc_create"] += 1
                ex_id = str(item.get("exhibit_id") or "")
                ex = exhibits.get(ex_id) or {}
                quote = str(item.get("quote") or "")
                text = texts.get(ex_id)
                reason = ""
                ext = pathlib.PurePosixPath(str(ex.get("path") or "")).suffix.lower()
                if not ex:
                    reason = "unknown exhibit"
                elif str(ex.get("role") or "").lower() in OWN_TEXT_ROLES:
                    reason = "cites the deliverable (the assistant's own text)"
                elif ext in UNQUOTABLE_EXTS:
                    reason = f"cites a {ext} file; its words are only in the companion .txt"
                elif text is None:
                    reason = "exhibit is not UTF-8 text"
                else:
                    cs, ce = item.get("char_start"), item.get("char_end")
                    if isinstance(cs, int) and isinstance(ce, int):
                        if text[cs:ce] != quote:
                            reason = "exhibit[char_start:char_end] differs from the quote"
                        elif len(text.encode("utf-8")) > LONG_DOC_BYTES and lst != "noise":
                            third = min(2, int(3 * cs / max(1, len(text))))
                            self.thirds[third] += 1
                            if third == 2:
                                self.rows["late-evidence-long-docs"].append({**key, "exhibit_id": ex_id, "bytes": len(text.encode("utf-8")), "position_pct": round(100 * cs / max(1, len(text)), 1)})
                    elif quote not in text:
                        reason = "quote not found in the exhibit"
                if reason:
                    broken_here += 1
                    c["quotes_broken"] += 1
                    if task == "documents.create":
                        c["quotes_broken_doc_create"] += 1
                    self.rows["broken-citations"].append({**key, "task": task, "list": f"{lst}[{i}]", "exhibit_id": ex_id, "reason": reason, "quote": quote[:160]})
        if broken_here:
            c["cases_broken_quotes"] += 1
            if str((case.get("review") or {}).get("verdict") or "") == "approved":
                c["broken_but_approved"] += 1

    def _check_doc_reads(self, key: dict, messages: list, calls: list, texts: dict) -> None:
        results = {m.get("tool_call_id"): str(m.get("content") or "") for m in messages if m.get("role") == "tool"}
        for tc in calls:
            if tc.get("name") != "doc.read":
                continue
            ex_id = str((tc.get("arguments") or {}).get("exhibit_id") or "")
            text, got = texts.get(ex_id), results.get(tc.get("id"), "")
            if text is None or not got.strip():
                continue
            self.c["doc_reads"] += 1
            if got.strip() not in text:
                self.c["doc_read_mismatch"] += 1
                self.rows["doc-read-mismatch"].append({**key, "exhibit_id": ex_id, "result_start": got.strip()[:120]})

    def report(self) -> dict:
        c, n = self.c, self.c["cases"] or 1
        top_template = self.templates.most_common(1)[0] if self.templates else ("", 0)
        top_openings = self.openings.most_common(10)
        over_templates = [(t, k) for t, k in self.templates.most_common() if _pct(k, n) > 2.0]
        over_openings = [(o, k) for o, k in self.openings.most_common() if o and _pct(k, n) > 2.0]
        for t, k in over_templates:
            self.rows["overused-templates"].append({"kind": "template_id", "value": t, "cases": k, "share_pct": _pct(k, n)})
        for o, k in over_openings:
            self.rows["overused-templates"].append({"kind": "opening", "value": o, "cases": k, "share_pct": _pct(k, n)})
        long_total = sum(self.thirds.values())
        thirds = [_pct(self.thirds[i], long_total) for i in range(3)]
        measures = {
            "quotes_absent_pct": (_pct(c["quotes_broken"], c["quotes"]), "== 0", c["quotes_broken"] == 0, True),
            "doc_create_quotes_absent_pct": (_pct(c["quotes_broken_doc_create"], c["quotes_doc_create"]), "== 0", c["quotes_broken_doc_create"] == 0, True),
            "broken_cases_marked_approved": (c["broken_but_approved"], "== 0", c["broken_but_approved"] == 0, True),
            "repeats": (c["repeats"], "== 0", c["repeats"] == 0, True),
            "validator_errors": (c["validator_errors"], "== 0", c["validator_errors"] == 0, True),
            "archives_outside_200_800_kb": (c["size_out_of_range"], "== 0", c["size_out_of_range"] == 0, True),
            "largest_template_pct": (_pct(top_template[1], n), "<= 2", _pct(top_template[1], n) <= 2.0, True),
            "largest_opening_pct": (_pct(top_openings[0][1], n) if top_openings else 0, "<= 2", not over_openings, True),
            "top10_openings_pct": (_pct(sum(k for _, k in top_openings), n), "< 6", _pct(sum(k for _, k in top_openings), n) < 6.0, False),
            **{f"{t}_pct": (_pct(self.tasks[t], n), f">= {v}", _pct(self.tasks[t], n) >= v, False) for t, v in THIN_ROW_TARGETS.items()},
            "real_source_exhibits_pct": (_pct(c["real_source_exhibits"], c["source_exhibits"]), ">= 50", _pct(c["real_source_exhibits"], c["source_exhibits"]) >= 50, False),
            "source_bytes_median": (int(statistics.median(self.source_lengths)) if self.source_lengths else 0, "the real page's length", None, False),
            "long_doc_evidence_thirds_pct": (thirds, "each 20-47", long_total == 0 or all(20 <= t <= 47 for t in thirds), True),
            "refusals_pct": (_pct(c["refusals"], n), "about 15 (13-20)", 13 <= _pct(c["refusals"], n) <= 20, True),
            "refusals_searched_pct": (_pct(c["refusals_searched"], c["refusals"]), "== 100", c["refusals_searched"] == c["refusals"], True),
            "refusals_with_kind_pct": (_pct(c["refusals_with_kind"], c["refusals"]), "== 100", c["refusals_with_kind"] == c["refusals"], False),
            "user_turns_p90": (_p90(self.user_turns), ">= 5", _p90(self.user_turns) >= 5, False),
            "tool_calls_p90": (_p90(self.tool_calls), ">= 8", _p90(self.tool_calls) >= 8, False),
            "final_answer_median_chars": (int(statistics.median(self.final_lengths)) if self.final_lengths else 0, ">= 150", (statistics.median(self.final_lengths) if self.final_lengths else 0) >= 150, False),
            "answer_field_median_chars": (int(statistics.median(self.answer_lengths)) if self.answer_lengths else 0, "short, as it is", None, False),
            "final_without_citation_pct": (_pct(c["final_without_citation"], n), "== 0", c["final_without_citation"] == 0, False),
            "variant_of_pct": (_pct(c["variant_of"], n), ">= 1.55 (400 in 25,776)", _pct(c["variant_of"], n) >= 1.55, False),
            "conflicts_filled_pct": (_pct(c["conflicts_filled"], n), ">= 80", _pct(c["conflicts_filled"], n) >= 80, False),
            "clarify_pct": (_pct(c["clarify"], n), ">= 1.63", _pct(c["clarify"], n) >= 1.63, False),
            "discovery_real_record_pct": (_pct(c["discovery_real"], c["discovery"]), ">= 25", c["discovery"] == 0 or _pct(c["discovery_real"], c["discovery"]) >= 25, False),
            "english_pct": (_pct(self.languages["en"], n), "35-40", 35 <= _pct(self.languages["en"], n) <= 40, False),
            "romanised_pct": (_pct(self.scripts["romanised"], n), ">= 3", _pct(self.scripts["romanised"], n) >= 3, False),
            "script_missing": (self.scripts["missing"], "== 0", self.scripts["missing"] == 0, False),
            "answer_span_duplicate_pct": (_pct(c["answer_span_duplicate"], c["answer_span"]), ">= 5", c["answer_span"] == 0 or _pct(c["answer_span_duplicate"], c["answer_span"]) >= 5, False),
            "doc_read_mismatch_pct": (_pct(c["doc_read_mismatch"], c["doc_reads"]), "== 0", c["doc_read_mismatch"] == 0, False),
            "archives_without_library": (c["archives_without_library"], "== 0", c["archives_without_library"] == 0, False),
            "warnings_mixed_digits": (c["warn_mixed_digits"], "== 0", c["warn_mixed_digits"] == 0, False),
            "warnings_repeated_turn": (c["warn_repeated_turn"], "== 0", c["warn_repeated_turn"] == 0, False),
            "warnings_near_duplicate": (c["warn_near_duplicate"], "== 0", c["warn_near_duplicate"] == 0, False),
            "sealed_cases": (c["sealed"], "about 1,000 in the sealed pack", None, False),
            **self.pages.finish(c["cases"]),
            "human_review_sheet": (
                {k: self.review[k] for k in ("rows", "expected_rows", "defect_pct", "readers")} if self.review else "not attached",
                f"attached, two readers, <= {r12_review_sheet.MAX_DEFECT_PCT}% defects",
                bool(self.review and self.review["pass"]),
                True,
            ),
        }
        hard_fail = [k for k, (_, _, ok, hard) in measures.items() if hard and ok is False]
        return {
            "archives": c["archives"],
            "cases": c["cases"],
            "ready": not hard_fail,
            "hard_failures": hard_fail,
            "below_target": [k for k, (_, _, ok, hard) in measures.items() if not hard and ok is False],
            "measures": {k: {"value": v, "target": t, "pass": ok} for k, (v, t, ok, _) in measures.items()},
            "tasks_pct": {t: _pct(k, n) for t, k in self.tasks.most_common()},
            "top_templates": [{"template_id": t, "pct": _pct(k, n)} for t, k in self.templates.most_common(15)],
            "top_openings": [{"opening": o, "pct": _pct(k, n)} for o, k in top_openings],
            "review_sheet_problems": (self.review or {}).get("problems", []),
        }

    def write_fixlist(self, out_dir: pathlib.Path) -> None:
        out_dir.mkdir(parents=True, exist_ok=True)
        rows_by_name = {**self.pages.rows, **self.rows}
        for name in ("broken-citations", "overused-templates", "late-evidence-long-docs", "refusals-without-search", "validator-errors", "doc-read-mismatch", "near-duplicates", "repeats", "overused-pages", "exhibits-without-url-licence", "text-hygiene", "sealed-problems"):
            rows = rows_by_name.get(name, [])
            fields = list(rows[0].keys()) if rows else ["archive", "case_id"]
            with open(out_dir / f"{name}.csv", "w", newline="", encoding="utf-8") as fh:
                w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
                w.writeheader()
                w.writerows(rows)


def _archives(targets: list[str]) -> list[pathlib.Path]:
    out: list[pathlib.Path] = []
    for t in targets:
        p = pathlib.Path(t)
        out.extend(sorted(p.rglob("*.zip")) if p.is_dir() else [p])
    return out


# Accepted size of one uploaded ZIP (docs/decisions/0017-upload-size-range.md).
MIN_CORPUS_ZIP_BYTES, MAX_CORPUS_ZIP_BYTES = 204_800, 819_200


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("targets", nargs="+")
    ap.add_argument("--report", default="")
    ap.add_argument("--fixlist", default="")
    ap.add_argument("--prior-hashes", default="")
    ap.add_argument("--write-hashes", default="")
    ap.add_argument("--no-programs", action="store_true", help="do not run the cases' program tests")
    ap.add_argument("--trust-programs", action="store_true", help="these are your own archives: run their programs also where they cannot be locked in")
    ap.add_argument("--skip-validator", action="store_true", help="measure only; do not run the R12 validator")
    ap.add_argument("--review-sample", default="", help="write the blind 200-case review sample (review-sheet.csv, reading.csv, key.csv, sources/) here")
    ap.add_argument("--review-sheet", default="", help="the filled review sheet to check")
    a = ap.parse_args(argv)
    prior = set()
    if a.prior_hashes:
        prior = {ln.strip() for ln in open(a.prior_hashes, encoding="utf-8") if re.fullmatch(r"[0-9a-f]{64}", ln.strip())}
    import r12_program_lock
    import r12_validator

    if a.trust_programs:
        r12_program_lock.allow_unlocked()
    batch = Batch(prior)
    archives = _archives(a.targets)
    for zp in archives:
        raw = zp.read_bytes()
        if not a.skip_validator:
            if not MIN_CORPUS_ZIP_BYTES <= len(raw) <= MAX_CORPUS_ZIP_BYTES:
                batch.c["size_out_of_range"] += 1
                batch.rows["size-out-of-range"].append({"archive": zp.name, "kb": round(len(raw) / 1024, 1), "accepted": "200-800 KB"})
            batch.add_validator(zp.name, r12_validator.validate_r12_zip_bytes(raw, run_programs=not a.no_programs))
        else:
            batch.c["archives"] += 1
        try:
            with zipfile.ZipFile(zp) as zf:
                batch.add_archive(zp.name, zf)
        except (zipfile.BadZipFile, KeyError) as exc:
            batch.c["validator_errors"] += 1
            batch.rows["validator-errors"].append({"archive": zp.name, "error": f"unreadable archive: {exc}"})
    if a.review_sheet:
        batch.review = r12_review_sheet.check_sheet(batch.sample_entries, pathlib.Path(a.review_sheet))
    if a.review_sample:
        by_name = {zp.name: zp for zp in archives}

        def read_exhibit(archive: str, path: str) -> bytes | None:
            with zipfile.ZipFile(by_name[archive]) as zf:
                return zf.read(path) if path in zf.namelist() else None

        count = r12_review_sheet.write_sample(batch.sample_entries, pathlib.Path(a.review_sample), read_exhibit)
        print(f"[gate] review sample: {count} cases in {a.review_sample}/review-sheet.csv (read with reading.csv)", file=sys.stderr)
    rep = batch.report()
    rep["programs_run"] = not (a.no_programs or a.skip_validator) and r12_program_lock.can_run()
    text = json.dumps(rep, ensure_ascii=False, indent=2)
    if a.report:
        pathlib.Path(a.report).write_text(text, encoding="utf-8")
    if a.fixlist:
        batch.write_fixlist(pathlib.Path(a.fixlist))
    if a.write_hashes:
        pathlib.Path(a.write_hashes).write_text("\n".join(sorted(prior | set(batch.case_hashes))) + "\n", encoding="utf-8")
    print(text)
    print("\nREADY: batch passes the hard rules." if rep["ready"] else f"\nNOT READY: {', '.join(rep['hard_failures'])}", file=sys.stderr)
    return 0 if rep["ready"] else 1


if __name__ == "__main__":
    sys.exit(main())
