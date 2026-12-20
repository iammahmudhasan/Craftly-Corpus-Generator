"""Batch measures from CORPUS-NOTE-20DEC-NIGHT, used by r12_batch_gate.py.

Pages: how often one source page is used, refusals per page, exhibits without a URL or
licence, and whether every page used for an answerable question also carries one question
it cannot answer. Behaviour: search-then-answer per language, refusals after a search,
several user turns, clarifying questions, long documents, two-passage answers. Hygiene and
the sealed pack: invisible characters and NFC, and sealed questions that share a page, a
template or a near-copy with a training case.
"""
from __future__ import annotations

import hashlib
import re
from collections import Counter, defaultdict

from r12_sealed import validate_sealed_case
from r12_text_hygiene import text_hygiene_problem

SEARCH_TOOL_RE = re.compile(r"^web\.(search|fetch)$")  # the search tool that returns a page; repo.search is not research
CITATION_RE = re.compile(r"\[[A-Za-z0-9_.:-]{1,40}\]")
LONG_DOC_BYTES = 30 * 1024
MAX_CASES_PER_PAGE = 3
MAX_REFUSALS_PER_PAGE = 2
OWN_TEXT_ROLES = {"deliverable", "output"}


def _pct(n: int, d: int) -> float:
    return round(100.0 * n / d, 2) if d else 0.0


def page_key(ex: dict, text: str | None) -> str | None:
    """One key per source page: its URL, or the hash of its text when it has none."""
    url = str(ex.get("source_url") or "").strip()
    if url.startswith(("http://", "https://")):
        return url.split("#", 1)[0].rstrip("/")
    if text:
        return "sha256:" + hashlib.sha256(text.encode("utf-8")).hexdigest()[:24]
    return None


def _hygiene(value: object) -> str | None:
    if isinstance(value, str):
        return text_hygiene_problem(value)
    if isinstance(value, list):
        return next((p for p in (_hygiene(v) for v in value) if p), None)
    if isinstance(value, dict):
        return next((p for p in (_hygiene(v) for v in value.values()) if p), None)
    return None


class PageMeasures:
    def __init__(self) -> None:
        self.c = Counter()
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.lang = Counter()
        self.page_cases: dict[str, list[str]] = defaultdict(list)
        self.page_refusals: dict[str, list[str]] = defaultdict(list)
        self.answerable_pages: set[str] = set()
        self.sealed: list[tuple[str, set[str], str, str]] = []
        self.train_pages: set[str] = set()
        self.train_templates: set[str] = set()
        self.train_sigs: set[str] = set()

    def add_case(self, key: dict, case: dict, messages: list, calls: list, exhibits: dict, texts: dict, sig: str) -> None:
        c = self.c
        label = f"{key['archive']}:{key['case_id']}"
        task = str(case.get("task") or "")
        lang = "bn" if str(case.get("language") or "") == "bn" else "en"
        self.lang[lang] += 1
        refusal = task == "abstain" or case.get("approach") == "abstain"
        searched = any(SEARCH_TOOL_RE.search(str(tc.get("name") or "")) for tc in calls)
        finals = [m for m in messages if m.get("role") == "assistant" and not m.get("tool_calls")]
        final = str(finals[-1].get("content") or "") if finals else ""
        if searched and not refusal and CITATION_RE.search(final):
            c[f"search_answer_{lang}"] += 1
        if searched and refusal:
            c["declined_after_search"] += 1
        if sum(1 for m in messages if m.get("role") == "user") >= 2:
            c["multi_user_turns"] += 1
        if str(case.get("script") or "") == "mixed":
            c["mixed"] += 1
        if task in ("code.debug", "code.write", "safety.injection"):
            c[task] += 1
        if isinstance(case.get("answer_span"), list):
            c["spans_all" if case.get("spans_required") == "all" else "spans_any"] += 1

        pages: set[str] = set()
        long_doc = False
        for ex_id, ex in exhibits.items():
            if str(ex.get("role") or "").lower() in OWN_TEXT_ROLES:
                continue
            text = texts.get(ex_id)
            if text is not None and len(text.encode("utf-8")) >= LONG_DOC_BYTES:
                long_doc = True
            if not str(ex.get("source_url") or "").strip() or not str(ex.get("licence") or ex.get("license") or "").strip():
                c["exhibits_without_url_or_licence"] += 1
                self.rows["exhibits-without-url-licence"].append({**key, "exhibit_id": ex_id, "path": ex.get("path")})
            pk = page_key(ex, text)
            if pk:
                pages.add(pk)
        if long_doc:
            c["long_doc_cases"] += 1
        for pk in pages:
            self.page_cases[pk].append(label)
            if refusal:
                self.page_refusals[pk].append(label)
            else:
                self.answerable_pages.add(pk)

        problem = _hygiene(case) or next((f'exhibit "{i}" {p}' for i, t in texts.items() if t and (p := text_hygiene_problem(t))), None)
        if problem:
            c["hygiene_cases"] += 1
            self.rows["text-hygiene"].append({**key, "problem": problem[:200]})

        template = str(case.get("template_id") or "")
        if case.get("split") == "sealed":
            c["sealed"] += 1
            err = validate_sealed_case(key["case_id"], case)
            if err:
                c["sealed_invalid"] += 1
                self.rows["sealed-problems"].append({**key, "problem": err[:200]})
            self.sealed.append((label, pages, template, sig))
        else:
            self.train_pages |= pages
            if template:
                self.train_templates.add(template)
            if sig:
                self.train_sigs.add(sig)

    def finish(self, n: int) -> dict:
        """Measures as {name: (value, target, ok, hard)}; fills the page and sealed fix lists."""
        c = self.c
        for pk, labels in self.page_cases.items():
            if len(labels) > MAX_CASES_PER_PAGE:
                c["pages_over_case_cap"] += 1
                self.rows["overused-pages"].append({"page": pk, "cases": len(labels), "refusals": len(self.page_refusals.get(pk, [])), "examples": " ".join(labels[:5])})
        for pk, labels in self.page_refusals.items():
            if len(labels) > MAX_REFUSALS_PER_PAGE:
                c["pages_over_refusal_cap"] += 1
        paired = sum(1 for pk in self.answerable_pages if self.page_refusals.get(pk))
        for label, pages, template, sig in self.sealed:
            why = []
            if pages & self.train_pages:
                why.append("shares a page with a training case")
            if template and template in self.train_templates:
                why.append("shares its template with a training case")
            if sig and sig in self.train_sigs:
                why.append("is a near-copy of a training case")
            if why:
                c["sealed_overlap"] += 1
                archive, cid = label.rsplit(":", 1)
                self.rows["sealed-problems"].append({"archive": archive, "case_id": cid, "problem": "; ".join(why)})
        bn, en = self.lang["bn"], self.lang["en"]
        return {
            "search_then_answer_bn_pct": (_pct(c["search_answer_bn"], bn), ">= 5", bn == 0 or _pct(c["search_answer_bn"], bn) >= 5, False),
            "search_then_answer_en_pct": (_pct(c["search_answer_en"], en), ">= 5", en == 0 or _pct(c["search_answer_en"], en) >= 5, False),
            "declined_after_search_pct": (_pct(c["declined_after_search"], n), ">= 5", _pct(c["declined_after_search"], n) >= 5, False),
            "multi_user_turns_pct": (_pct(c["multi_user_turns"], n), ">= 15", _pct(c["multi_user_turns"], n) >= 15, False),
            "long_doc_cases_pct": (_pct(c["long_doc_cases"], n), ">= 10", _pct(c["long_doc_cases"], n) >= 10, False),
            "mixed_pct": (_pct(c["mixed"], n), ">= 3", _pct(c["mixed"], n) >= 3, False),
            "code_debug_pct": (_pct(c["code.debug"], n), ">= 3", _pct(c["code.debug"], n) >= 3, False),
            "code_write_pct": (_pct(c["code.write"], n), ">= 3", _pct(c["code.write"], n) >= 3, False),
            "injection_pct": (_pct(c["safety.injection"], n), ">= 3", _pct(c["safety.injection"], n) >= 3, False),
            "two_passage_sets_pct": (_pct(c["spans_all"], n), ">= 1.94 (500 in 25,776)", _pct(c["spans_all"], n) >= 1.94, False),
            "pages_over_3_cases": (c["pages_over_case_cap"], "== 0", c["pages_over_case_cap"] == 0, False),
            "pages_over_2_refusals": (c["pages_over_refusal_cap"], "== 0", c["pages_over_refusal_cap"] == 0, False),
            "answer_pages_with_unanswerable_pct": (_pct(paired, len(self.answerable_pages)), "== 100", paired == len(self.answerable_pages), False),
            "exhibits_without_url_or_licence": (c["exhibits_without_url_or_licence"], "== 0", c["exhibits_without_url_or_licence"] == 0, False),
            "text_hygiene_cases": (c["hygiene_cases"], "== 0", c["hygiene_cases"] == 0, True),
            "sealed_invalid": (c["sealed_invalid"], "== 0", c["sealed_invalid"] == 0, True),
            "sealed_overlap_with_training": (c["sealed_overlap"], "== 0", c["sealed_overlap"] == 0, True),
        }
