"""Evidence grounding, UTF-8 offset verification, Python/calc receipts, and course-correction rules."""
from __future__ import annotations

import ast
from decimal import ROUND_HALF_EVEN, Decimal
import hashlib
import math
import operator
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

try:
    from r12_traceback import same_traceback_output
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from r12_traceback import same_traceback_output

VALID_SPLITS = frozenset({"train", "evaluation", "sealed"})
VALID_SKILLS = frozenset({
    "report",
    "presentation",
    "explanation",
    "research",
    "math_python",
    "discovery",
    "tools_chain",
    "multiturn",
    "structured_output",
    "abstain",
    "safety_injection",
    "coding_assist",
})
VALID_APPROACHES = frozenset({
    "direct_answer",
    "fetch_and_cite",
    "python.compute",
    "clarify_first",
    "abstain",
    "create_report",
    "create_presentation",
    "explain_stepwise",
})
VALID_REVIEW_VERDICTS = frozenset({"approved", "needs_fix", "needs_revision", "rejected"})
PLACEHOLDER_TOOL_NAME_RE = re.compile(r"^(?:developed\s+by\s+craftly|craftly'?s?\s+development\s+team)", re.I)
VALID_FACT_STATUSES = frozenset({"in_force", "superseded", "disputed", "void", "requested", "pending"})
VALID_HYP_STATUSES = frozenset({"proposed", "tested", "refuted", "supported", "supported_within_scope", "unresolved"})
VALID_OBL_STATES = frozenset({"open", "delivered", "held", "out_of_scope"})

SAFE_META_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}$")
# re.ASCII: without it \d also matches Bangla digits, which the website and edge validators reject.
ISO_DATE_ONLY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$", re.ASCII)
REVIEW_EXAMPLE = '"review": {"reviewer": "<who checked it>", "date": "YYYY-MM-DD", "verdict": "approved"}'
PLACEHOLDER_RIGHTS_RE = re.compile(r"^(?:pending\s*review|pending|unknown|tbd|todo|none|n/a)$", re.I)
SOFTWARE_PROJECT_DRIFT_RE = re.compile(
    r"\b(?:compiler|lexer|parser\s+combinator|bytecode\s+vm|virtual\s+machine|task\s+scheduler|schema\s+migrator|kv\s+store|raft\s+consensus|mini[-\s]+interpreter)\b",
    re.I,
)
SLIDE_HEADING_RE = re.compile(
    r"(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+",
    re.I,
)
EXPLANATION_STEP_RE = re.compile(
    r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,6}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Phase|পর্ব)\s*[-#:.]?\s*[\d০-৯]+|[\d০-৯]+[.):]\s+\S|(?:প্রথম|দ্বিতীয়|দ্বিতীয়|তৃতীয়|তৃতীয়|চতুর্থ|পঞ্চম|১ম|২য়|২য়|৩য়|৩য়)\s+(?:ধাপ|পর্ব|স্তর|উপায়|উপায়ে))",
    re.I,
)
_CODE_MARK_RE = re.compile(r"[A-Za-z_=(){}\[\]<>/\\:;]")
_INLINE_CODE_RE = re.compile(r"```[\s\S]*?```|`([^`\n]*)`")


def unwrap_prose_code(s: str) -> str:
    """Inline code that holds no code (`1600`, `১,০৯০.৫০ টাকা`) is prose: drop its backticks so its numbers are checked."""
    return _INLINE_CODE_RE.sub(lambda m: m.group(0) if m.group(1) is None or _CODE_MARK_RE.search(m.group(1)) else m.group(1), s)


FENCE_AND_BRACKET_RE = re.compile(r"```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]")
LINE_ORDINAL_RE = re.compile(
    r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*[\d০-৯]{1,3}|[\d০-৯]{1,3}[.):])(?=\s|\*)",
    re.I,
)
BN_ORDINAL_DATE_RE = re.compile(
    r"[\d০-৯]+(?:ই|শে|ঠা|রা|লা|তম|য়|ষ্ঠ|র্থ)(?=\s|$|[.,।?!:;)\"'\-—–])|(?:[১-৯][\d০-৯]*|[০-৯]+)ম(?=\s|$|[.,।?!:;)\"'\-—–])"
)
TECH_ID_PREFIX_RE = re.compile(
    r"(?:\b(?:RFC|ISO|IEC|IEEE|WCAG|UAX|INC|SOP|INV|REC|CL|ANNEX|SEC|SECTION|PAGE|PAGES|VOL|NO|HTTP|PORT|TIER|PHASE|PART|SLIDE|STEP|ROW|COL|COLUMN|LINE|CHAPTER|CLAUSE|TABLE|FIGURE|FIG|ITEM|ATTEMPT|BATCH|RULE|STAGE|TRIAL|RUN|SAMPLE|Q|V)|(?:^|[\s(\[—–\-*])(?:ধারা|উপধারা|অনুচ্ছেদ|পরিচ্ছেদ|তফসিল|বিধি|প্রজ্ঞাপন|স্মারক|পৃষ্ঠা|অধ্যায়|সারণি|তালিকা|ভার্সন|নম্বর|ধাপ|স্লাইড|সাল))\s*[:=#/-]?\s*[\d০-৯]+(?:\.[\d০-৯]+)*|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}/[\d০-৯]{1,2}/[\d০-৯]{2,4}(?![\d০-৯A-Za-z_])|(?<![\d০-৯A-Za-z_])[\d০-৯]{1,2}:[\d০-৯]{2}(?::[\d০-৯]{2}(?:\s*(?:AM|PM|UTC|GMT|BST|টা))?|\s*(?:AM|PM|UTC|GMT|BST|টা))(?![\d০-৯A-Za-z_])|\b24/7\b|২৪/৭",
    re.I,
)
TEXT_PROGRAM_EXT_RE = re.compile(r"\.(?:py|js|jsx|ts|tsx|mjs|cjs|json|sql|sh|bash|yml|yaml|toml|md|txt|csv|html|css)$", re.I)
UNIT_SCALE_CUES_RE = re.compile(r"\b(?:thousand|million|billion|lakh|lac|crore|k|mn|bn|cr)\b|হাজার|লাখ|লক্ষ|কোটি|বিলিয়ন", re.I)
COMPACT_SCALE_CUE_RE = re.compile(r"(?<![A-Za-z])[\d০-৯]+(?:\.[\d০-৯]+)?\s*(?:[KMBT]|[Cc]r|[Mm]n|[Bb]n|[Ll]akh)\b")
NUM_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9_.-])[\d০-৯]+(?:,(?:[\d০-৯]{3}|[\d০-৯]{2}(?=,[\d০-৯]{2,3})))*(?:\.[\d০-৯]+)?(?![A-Za-z0-9_.-])")
BN_TO_ASCII = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")

_BIN_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}
_UNARY_OPS = {ast.UAdd: operator.pos, ast.USub: operator.neg}
def _calc_round(x: float, nd: float | None = None) -> float:
    """calc's round(): the number as written in decimal, ties to the even digit (prompt: round(2.675, 2)
    prints 2.68). Python's round() works on the binary float, where 2.675 is 2.67499..., and said 2.67.
    Fifteen digits, as on the website: 28.125000000000007 is the 28.125 that the exact replay sees."""
    places = 0 if nd is None else int(nd)
    return float(Decimal(format(float(x), ".15g")).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_EVEN))


_MATH_FUNCS = {
    "abs": abs,
    "round": lambda x, nd=None: _calc_round(x, nd),
    "min": min,
    "max": max,
    "sum": sum,
    "pow": pow,
    "sqrt": math.sqrt,
    "floor": math.floor,
    "ceil": math.ceil,
    "log": math.log,
    "log10": math.log10,
    "int": lambda x: float(int(x)),
    "float": float,
}


def sha256_text(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def safe_eval_calc(expr: str) -> float:
    """Safely evaluate basic arithmetic/math expressions without Python eval()."""
    cleaned = re.sub(r"(?<=\d),(?=(?:\d{2},)*\d{3}(?!\d))", "", (expr or "").strip().translate(BN_TO_ASCII))
    if not cleaned or len(cleaned) > 400:
        raise ValueError("calc expression empty or too long")
    node = ast.parse(cleaned, mode="eval")

    def _eval(n: ast.AST) -> float:
        if isinstance(n, ast.Expression):
            return _eval(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)) and not isinstance(n.value, bool):
            return float(n.value)
        if isinstance(n, ast.BinOp) and type(n.op) in _BIN_OPS:
            left, right = _eval(n.left), _eval(n.right)
            if isinstance(n.op, ast.Pow) and abs(right) > 1000:
                raise ValueError("exponent too large")
            return float(_BIN_OPS[type(n.op)](left, right))
        if isinstance(n, ast.UnaryOp) and type(n.op) in _UNARY_OPS:
            return float(_UNARY_OPS[type(n.op)](_eval(n.operand)))
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in _MATH_FUNCS and not n.keywords:
            args = [_eval(a) for a in n.args]
            return float(_MATH_FUNCS[n.func.id](*args))
        if isinstance(n, (ast.Tuple, ast.List)):
            return [_eval(elt) for elt in n.elts]  # type: ignore[return-value]
        raise ValueError(f"unsupported calc AST node: {type(n).__name__}")

    val = _eval(node)
    if isinstance(val, list):
        raise ValueError("a list or tuple is not one number: wrap it in sum(), min() or max(), or use python.run for several values")
    if not isinstance(val, (int, float)) or not math.isfinite(val):
        raise ValueError("non-finite calc result")
    return float(val)


def run_python_code_sandbox(code: str, cwd: str | None = None, timeout_sec: int = 8) -> dict:
    """Execute Python snippet in an isolated subprocess and return an execution receipt."""
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    with tempfile.TemporaryDirectory(prefix="r12_pyrun_") as tmpdir:
        run_dir = cwd or tmpdir
        proc = subprocess.run(
            [sys.executable, "-c", code],
            cwd=run_dir,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
        )
        stdout = (proc.stdout or "").replace("\r\n", "\n")
        stderr = (proc.stderr or "").replace("\r\n", "\n")
        combined = stdout
        if stderr:
            combined = f"{stdout}\n{stderr}" if stdout and not stdout.endswith("\n") else f"{stdout}{stderr}"
        return {
            "tool_name": "python.run",
            "code_sha256": sha256_text(code),
            "python_version": py_ver,
            "stdout": stdout,
            "stderr": stderr,
            "combined": combined,
            "exit_code": int(proc.returncode),
            "result_sha256": sha256_text(stdout),
        }


def make_calc_receipt(expression: str, tool_call_id: str | None = None) -> dict:
    """Evaluate a calc expression safely and build its verified execution receipt."""
    val = safe_eval_calc(expression)
    formatted = str(int(val)) if val.is_integer() else f"{val:.10g}"
    rec = {
        "tool_name": "calc",
        "expression": expression,
        "code_sha256": sha256_text(expression),
        "verified_result": int(val) if val.is_integer() else val,
        "stdout": formatted,
        "exit_code": 0,
        "result_sha256": sha256_text(formatted),
    }
    if tool_call_id:
        rec["tool_call_id"] = tool_call_id
    return rec


def _check_utf8_offset_span(
    cid: str,
    label: str,
    item: dict,
    exhibit_texts: dict[str, str],
) -> None:
    ex_id = str(item.get("exhibit_id") or "").strip()
    quote = item.get("quote")
    cs = item.get("char_start")
    ce = item.get("char_end")
    if ex_id not in exhibit_texts:
        raise ValueError(f"Case {cid}: {label} references unknown exhibit_id '{ex_id}'")
    if not isinstance(quote, str) or not quote:
        raise ValueError(f"Case {cid}: {label} requires non-empty quote string")
    if type(cs) is not int or type(ce) is not int or cs < 0 or ce <= cs:
        raise ValueError(f"Case {cid}: {label} requires integer char_start/char_end (0 <= start < end)")
    ex_txt = exhibit_texts[ex_id]
    if ce > len(ex_txt):
        raise ValueError(f"Case {cid}: {label} char_end ({ce}) exceeds exhibit length ({len(ex_txt)})")
    if ex_txt[cs:ce] != quote:
        raise ValueError(f"Case {cid}: {label} exhibit[{cs}:{ce}] does not match quote verbatim")


def validate_case_grounding_and_offsets(
    cid: str,
    case: dict,
    exhibit_texts: dict[str, str],
) -> dict:
    """Validate passages, facts, claims, conflicts, hypotheses, obligations, and exact offsets."""
    passages = case.get("passages")
    facts = case.get("facts")
    claims = case.get("claims")
    conflicts = case.get("conflicts")
    hypotheses = case.get("hypotheses")
    obligations = case.get("obligations")

    for name, val in (
        ("passages", passages),
        ("facts", facts),
        ("claims", claims),
        ("conflicts", conflicts),
        ("hypotheses", hypotheses),
        ("obligations", obligations),
    ):
        if not isinstance(val, list):
            raise ValueError(f"Case {cid}: '{name}' must be an array (Evidence Grounding Layer)")

    passage_ids: set[str] = set()
    for idx, p in enumerate(passages):
        if not isinstance(p, dict):
            raise ValueError(f"Case {cid}: passages[{idx}] must be an object")
        pid = str(p.get("passage_id") or "").strip()
        if not SAFE_META_ID_RE.fullmatch(pid):
            raise ValueError(f"Case {cid}: passages[{idx}] missing valid passage_id")
        passage_ids.add(pid)
        _check_utf8_offset_span(cid, f"passages[{idx}]", p, exhibit_texts)

    for idx, cit in enumerate(case.get("citations") or []):
        if isinstance(cit, dict):
            _check_utf8_offset_span(cid, f"citations[{idx}]", cit, exhibit_texts)

    has_late_correction = False
    for idx, n in enumerate(case.get("noise") or []):
        if isinstance(n, dict):
            _check_utf8_offset_span(cid, f"noise[{idx}]", n, exhibit_texts)
            if n.get("relevant") is True:
                has_late_correction = True

    if exhibit_texts and not passages:
        raise ValueError(f"Case {cid}: cases with exhibits require >= 1 grounded entry in passages[]")

    fact_ids: set[str] = set()
    for idx, f in enumerate(facts):
        if not isinstance(f, dict):
            raise ValueError(f"Case {cid}: facts[{idx}] must be an object")
        fid = str(f.get("fact_id") or "").strip()
        pid = str(f.get("passage_id") or "").strip()
        stmt = str(f.get("statement") or "").strip()
        status = str(f.get("status") or "").strip()
        if not SAFE_META_ID_RE.fullmatch(fid) or not stmt:
            raise ValueError(f"Case {cid}: facts[{idx}] requires fact_id and statement")
        if pid and pid not in passage_ids:
            raise ValueError(f"Case {cid}: facts[{idx}] references unknown passage_id '{pid}'")
        if status and status not in VALID_FACT_STATUSES:
            raise ValueError(f"Case {cid}: facts[{idx}] invalid status '{status}'")
        fact_ids.add(fid)

    if facts and not claims:
        raise ValueError(f"Case {cid}: cases with facts[] require >= 1 linked entry in claims[]")
    for idx, cl in enumerate(claims):
        if not isinstance(cl, dict):
            raise ValueError(f"Case {cid}: claims[{idx}] must be an object")
        clid = str(cl.get("claim_id") or "").strip()
        stmt = str(cl.get("statement") or "").strip()
        fids = cl.get("fact_ids")
        if not SAFE_META_ID_RE.fullmatch(clid) or not stmt:
            raise ValueError(f"Case {cid}: claims[{idx}] requires claim_id and statement")
        if not isinstance(fids, list) or not fids or any(str(x).strip() not in fact_ids for x in fids):
            raise ValueError(f"Case {cid}: claims[{idx}].fact_ids must reference valid facts[] IDs")

    for idx, cf in enumerate(conflicts):
        if not isinstance(cf, dict) or not str(cf.get("topic") or "").strip():
            raise ValueError(f"Case {cid}: conflicts[{idx}] must be an object with topic")
        cf_fids = cf.get("fact_ids")
        if isinstance(cf_fids, list):
            for x in cf_fids:
                if fact_ids and str(x).strip() not in fact_ids:
                    raise ValueError(f"Case {cid}: conflicts[{idx}].fact_ids references unknown fact_id '{x}'")

    if has_late_correction and case.get("task") != "abstain" and not conflicts:
        # Allowed when a single-exhibit correction note is marked in noise[] without inter-source conflict.
        pass

    for idx, hyp in enumerate(hypotheses):
        if not isinstance(hyp, dict) or not str(hyp.get("statement") or "").strip():
            raise ValueError(f"Case {cid}: hypotheses[{idx}] requires statement")
        hst = str(hyp.get("status") or "").strip()
        if hst and hst not in VALID_HYP_STATUSES:
            raise ValueError(f"Case {cid}: hypotheses[{idx}] invalid status '{hst}'")

    if not obligations:
        raise ValueError(f"Case {cid}: obligations[] must contain at least one task obligation")
    for idx, obl in enumerate(obligations):
        if not isinstance(obl, dict) or not str(obl.get("slot") or "").strip():
            raise ValueError(f"Case {cid}: obligations[{idx}] requires slot")
        ost = str(obl.get("state") or "").strip()
        if ost not in VALID_OBL_STATES:
            raise ValueError(f"Case {cid}: obligations[{idx}] invalid state '{ost}'")

    return {
        "has_grounding": bool(passages and facts and claims) or (not exhibit_texts and bool(obligations)),
        "exact_offsets": True,
    }


# Review marker r12_legacy_backfill.py writes on old cases nobody reviewed. Only the
# training exporters accept it (training_mode); the upload gate still demands a review.
UNREVIEWED_LEGACY_VERDICT = "unreviewed_legacy"


def validate_case_course_metadata(
    cid: str,
    case: dict,
    last_assistant_text: str,
    exhibit_texts: dict[str, str] | None = None,
    *,
    allow_unreviewed_legacy: bool = False,
) -> dict:
    """Validate family/template/split, skill, presentation/explanation, rights, review, tools, and approach."""
    family_id = str(case.get("family_id") or "").strip()
    template_id = str(case.get("template_id") or "").strip()
    split = str(case.get("split") or "").strip()
    skill = str(case.get("skill") or "").strip()
    rights_status = str(case.get("rights_status") or "").strip()
    approach = str(case.get("approach") or "").strip()
    approach_why = str(case.get("approach_why") or "").strip()

    if not SAFE_META_ID_RE.fullmatch(family_id):
        raise ValueError(f"Case {cid}: missing valid family_id")
    if not SAFE_META_ID_RE.fullmatch(template_id):
        raise ValueError(f"Case {cid}: missing valid template_id")
    if split not in VALID_SPLITS:
        raise ValueError(f"Case {cid}: split must be 'train', 'evaluation' or 'sealed'")
    if skill not in VALID_SKILLS:
        raise ValueError(
            f"Case {cid}: invalid or missing skill '{skill}' (use one of: {', '.join(sorted(VALID_SKILLS))}; "
            'a web search case is "research")'
        )
    if not rights_status or PLACEHOLDER_RIGHTS_RE.match(rights_status):
        raise ValueError(f"Case {cid}: rights_status must be filled (not empty/pending review)")
    if approach not in VALID_APPROACHES or len(approach_why) < 12:
        raise ValueError(f"Case {cid}: valid approach and >=12-char approach_why are required")

    rev = case.get("review")
    if not isinstance(rev, dict):
        raise ValueError(f"Case {cid}: human review object is missing; run corpus_check.py finish, which writes it, or after a person checks the case add {REVIEW_EXAMPLE}")
    if allow_unreviewed_legacy and str(rev.get("verdict") or "").strip() == UNREVIEWED_LEGACY_VERDICT:
        pass
    elif not str(rev.get("reviewer") or "").strip():
        raise ValueError(f"Case {cid}: review.reviewer is required (the ID of the person who checked the case)")
    elif not ISO_DATE_ONLY_RE.fullmatch(str(rev.get("date") or "").strip()):
        raise ValueError(f"Case {cid}: review.date must be YYYY-MM-DD in English digits (0-9), got \"{str(rev.get('date') or '').strip()[:40]}\"")
    elif str(rev.get("verdict") or "").strip() not in VALID_REVIEW_VERDICTS:
        raise ValueError(f"Case {cid}: review.verdict must be approved | needs_fix | needs_revision | rejected, got \"{str(rev.get('verdict') or '').strip()[:40]}\"")
    elif (verdict := str(rev.get("verdict")).strip()) != "approved":
        raise ValueError(f"Case {cid}: review.verdict is \"{verdict}\"; only approved cases may be uploaded (fix it or hold it back)")

    ctools = case.get("tools_used")
    if not isinstance(ctools, list) or not ctools:
        raise ValueError(f"Case {cid}: per-case tools_used array is required")
    for t_entry in ctools:
        t_name = t_entry.strip() if isinstance(t_entry, str) else str((t_entry or {}).get("name") or "").strip() if isinstance(t_entry, dict) else ""
        if not t_name or PLACEHOLDER_TOOL_NAME_RE.match(t_name):
            raise ValueError(
                f"Case {cid}: tools_used must name real drafting tool(s) (e.g. gemini-2.5-pro, claude-sonnet, human), not '{t_name or 'empty'}'"
            )

    all_asst = "\n".join(
        m["content"] for m in (case.get("messages") or []) if m.get("role") == "assistant" and isinstance(m.get("content"), str)
    )
    combined = f"{case.get('answer', '')}\n{last_assistant_text}"
    if skill == "presentation":
        slides_data = case.get("slides") if isinstance(case.get("slides"), list) else None
        slide_corpus = f"{combined}\n{all_asst}\n" + "\n".join((exhibit_texts or {}).values())
        slide_headers = SLIDE_HEADING_RE.findall(slide_corpus)
        slide_count = len(slides_data) if slides_data else len(slide_headers)
        if slide_count < 3:
            raise ValueError(f"Case {cid}: presentation skill requires >=3 ordered slides (Slide 1..N or slides[])")
        if slides_data:
            for si, sl in enumerate(slides_data):
                if not isinstance(sl, dict) or not str(sl.get("title") or "").strip():
                    raise ValueError(f"Case {cid}: slides[{si}] missing title")
                bullets = sl.get("bullets") or []
                if len(bullets) > 8:
                    raise ValueError(f"Case {cid}: slides[{si}] exceeds 8 bullets (risk of clipped slide)")

    if skill == "explanation":
        expl_corpus = (
            f"{combined}\n{all_asst}\n" + "\n".join((exhibit_texts or {}).values())
            if case.get("task") == "documents.create"
            else f"{combined}\n{all_asst}"
        )
        if len(EXPLANATION_STEP_RE.findall(expl_corpus)) < 2 and len(last_assistant_text.strip()) < 160 and len(all_asst.strip()) < 240:
            raise ValueError(f"Case {cid}: explanation skill requires clear step-by-step teaching structure")

    task = str(case.get("task") or "")
    if task in ("code.write", "code.debug") or skill == "coding_assist":
        user_blob = " ".join(str(m.get("content") or "") for m in (case.get("messages") or []) if m.get("role") == "user")
        if SOFTWARE_PROJECT_DRIFT_RE.search(user_blob):
            raise ValueError(f"Case {cid}: software compiler/parser/scheduler/migrator project rejected (Python must serve reasoning/data)")

    return {"family_id": family_id, "template_id": template_id, "split": split, "skill": skill}


def _norm_unittest_timing_text(text: str) -> str:
    return re.sub(r"(Ran \d+ tests? in )\d+(?:\.\d+)?s", r"\1Ts", text)


def validate_case_receipts_doc_read_and_numbers(
    cid: str,
    task: str,
    messages: list[dict],
    exhibit_texts: dict[str, str],
    answer: object,
    last_assistant_text: str,
    *,
    execute_python: bool = False,
    prog_files: dict[str, bytes] | None = None,
) -> dict:
    """Validate execution receipts on python.run/calc, concise doc.read, chain depth, and number tracing."""
    calls_by_id: dict[str, dict] = {}
    tool_chars = 0
    assistant_chars = 0
    tool_text_corpus: list[str] = []
    user_text_corpus: list[str] = []
    chain_calls = 0

    for m in messages:
        role = m.get("role")
        content = m.get("content")
        if role == "user":
            if isinstance(content, str) and content.strip():
                user_text_corpus.append(content)
        elif role == "assistant":
            if isinstance(content, str):
                assistant_chars += len(content.strip())
            rc = m.get("reasoning_content")
            if isinstance(rc, str):
                assistant_chars += len(rc.strip())
            for tc in m.get("tool_calls") or []:
                calls_by_id[str(tc.get("id") or "")] = tc
                chain_calls += 1
        elif role == "tool":
            txt = content if isinstance(content, str) else ""
            tool_chars += len(txt)
            tool_text_corpus.append(txt)
            tc = calls_by_id.get(str(m.get("tool_call_id") or "").strip())
            if not tc:
                continue
            tname = tc.get("name")
            args = tc.get("arguments") or {}
            if tname == "doc.read":
                ex_id = str(args.get("exhibit_id") or "").strip()
                ex_full = exhibit_texts.get(ex_id, "")
                if len(ex_full) > 2500 and len(txt) > max(12000, int(len(ex_full) * 0.58)):
                    raise ValueError(
                        f"Case {cid}: doc.read returned full {len(ex_full)}-char exhibit ({len(txt)} chars); return only targeted excerpt/section"
                    )
            elif tname in ("python.run", "calc"):
                rec = m.get("execution_receipt")
                if not isinstance(rec, dict):
                    raise ValueError(f"Case {cid}: {tname} tool message requires verified execution_receipt")
                if rec.get("verified_result") is not None:
                    tool_text_corpus.append(str(rec["verified_result"]))
                if isinstance(rec.get("stdout"), str) and rec["stdout"]:
                    tool_text_corpus.append(rec["stdout"])
                # The expression or code the model ran is on screen with its receipt: its operands are traceable.
                tool_text_corpus.append(str(args.get("code" if tname == "python.run" else "expression") or ""))
                if tname == "python.run":
                    code = str(args.get("code") or "")
                    if rec.get("code_sha256") != sha256_text(code):
                        raise ValueError(f"Case {cid}: python.run execution_receipt.code_sha256 mismatch")
                    if not isinstance(rec.get("python_version"), str) or not rec["python_version"].strip():
                        raise ValueError(f"Case {cid}: python.run execution_receipt missing python_version")
                    if type(rec.get("exit_code")) is not int:
                        raise ValueError(f"Case {cid}: python.run execution_receipt missing integer exit_code")
                    r_out = rec.get("stdout")
                    if not isinstance(r_out, str) or rec.get("result_sha256") != sha256_text(r_out):
                        raise ValueError(f"Case {cid}: python.run execution_receipt.result_sha256 mismatch")
                    if execute_python and code.strip():
                        if prog_files:
                            with tempfile.TemporaryDirectory(prefix=f"r12_rcpt_{cid}_") as py_tmp:
                                root = Path(py_tmp)
                                for rel, data in prog_files.items():
                                    dest = root / rel
                                    dest.parent.mkdir(parents=True, exist_ok=True)
                                    dest.write_bytes(data)
                                live = run_python_code_sandbox(code, cwd=str(root))
                        else:
                            live = run_python_code_sandbox(code)
                        if live["exit_code"] != rec["exit_code"]:
                            raise ValueError(
                                f"Case {cid}: python.run live sandbox exit_code {live['exit_code']} != receipt {rec['exit_code']}"
                            )
                        norm_r_out = _norm_unittest_timing_text(r_out)
                        live_variants = {
                            live["stdout"],
                            live.get("combined", live["stdout"]),
                            _norm_unittest_timing_text(live["stdout"]),
                            _norm_unittest_timing_text(live.get("combined", live["stdout"])),
                        }
                        if r_out not in live_variants and norm_r_out not in live_variants:
                            if not (
                                live["exit_code"] != 0
                                and r_out.strip()
                                and (
                                    r_out.strip() in live.get("combined", "")
                                    or same_traceback_output(r_out, live.get("combined", live["stdout"]))
                                )
                            ):
                                raise ValueError(f"Case {cid}: python.run live sandbox output mismatch vs execution_receipt")
                else:
                    expr = str(args.get("expression") or "")
                    if rec.get("code_sha256") != sha256_text(expr):
                        raise ValueError(f"Case {cid}: calc execution_receipt.code_sha256 mismatch")
                    r_out = rec.get("stdout")
                    if not isinstance(r_out, str) or rec.get("result_sha256") != sha256_text(r_out):
                        raise ValueError(f"Case {cid}: calc execution_receipt.result_sha256 mismatch")
                    expected = safe_eval_calc(expr)
                    try:
                        reported = float(str(rec.get("verified_result", r_out)).translate(BN_TO_ASCII).replace(",", ""))
                    except ValueError as exc:
                        raise ValueError(f"Case {cid}: calc execution_receipt non-numeric result") from exc
                    if abs(reported - expected) > max(1e-4, abs(expected) * 1e-5):
                        raise ValueError(f"Case {cid}: calc expression '{expr}' evaluates to {expected}, not {reported}")

    if task == "tools.chain" and chain_calls < 3:
        raise ValueError(f"Case {cid}: tools.chain requires >=3 meaningful tool calls (got {chain_calls})")

    # Number tracing: multi-digit or decimal numbers in final answer must trace to exhibit/tool/program outputs or user prompt
    if task not in ("abstain", "safety.injection") and (exhibit_texts or tool_text_corpus):
        prog_text_corpus = [
            raw_b.decode("utf-8", errors="replace")
            for rel_p, raw_b in (prog_files or {}).items()
            if TEXT_PROGRAM_EXT_RE.search(rel_p)
        ]
        haystack = (
            "\n".join(exhibit_texts.values())
            + "\n"
            + "\n".join(prog_text_corpus)
            + "\n"
            + "\n".join(tool_text_corpus)
            + "\n"
            + "\n".join(user_text_corpus)
        ).translate(BN_TO_ASCII).replace(",", "")
        hay_nums: list[float] = []
        for hm in re.finditer(r"\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", haystack):
            try:
                hv = float(hm.group(0))
                if math.isfinite(hv):
                    hay_nums.append(hv)
            except ValueError:
                pass
        ans_blob = unwrap_prose_code(unicodedata.normalize("NFC", f"{answer if isinstance(answer, str) else ''}\n{last_assistant_text}"))
        cleaned = FENCE_AND_BRACKET_RE.sub(" ", ans_blob)
        cleaned = LINE_ORDINAL_RE.sub(" ", cleaned)
        cleaned = BN_ORDINAL_DATE_RE.sub(" ", cleaned)
        cleaned = TECH_ID_PREFIX_RE.sub(" ", cleaned).translate(BN_TO_ASCII)
        for m in NUM_TOKEN_RE.finditer(cleaned):
            tok = m.group(0).replace(",", "")
            try:
                num_v = float(tok)
            except ValueError:
                continue
            if "." not in tok and num_v < 10:
                continue
            trimmed_tok = f"{num_v:g}"
            int_tok = str(int(round(num_v))) if num_v.is_integer() else tok
            if tok in haystack or trimmed_tok in haystack or int_tok in haystack:
                continue
            strict_precision = task == "discovery.search"
            tol = max(1e-6, abs(num_v) * 1e-6) if strict_precision else max(0.02, abs(num_v) * 1e-3)
            pct_tol = max(1e-6, abs(num_v) * 1e-6) if strict_precision else max(1e-4, abs(num_v) * 1e-3)
            has_scale_cue = bool(
                UNIT_SCALE_CUES_RE.search(haystack)
                or UNIT_SCALE_CUES_RE.search(ans_blob)
                or COMPACT_SCALE_CUE_RE.search(haystack)
                or COMPACT_SCALE_CUE_RE.search(ans_blob)
            )
            scale_factors = (1e3, 1e5, 1e6, 1e7) if has_scale_cue else ()
            if not any(
                abs(hv - num_v) <= tol
                or abs(hv * 100.0 - num_v) <= tol
                or abs(hv / 100.0 - num_v) <= pct_tol
                or any(abs(hv * sf - num_v) <= tol or abs(hv / sf - num_v) <= pct_tol for sf in scale_factors)
                for hv in hay_nums
            ):
                raise ValueError(f"Case {cid}: number '{m.group(0)}' in answer is not traceable to exhibits or tool outputs")

    return {"assistant_chars": assistant_chars, "tool_chars": tool_chars}


def _final_assistant_length(case: dict) -> int:
    msgs = case.get("messages") if isinstance(case.get("messages"), list) else []
    for m in reversed(msgs):
        if isinstance(m, dict) and m.get("role") == "assistant" and isinstance(m.get("content"), str):
            return len(m["content"].strip())
    return 0


def _count_user_turns(case: dict) -> int:
    msgs = case.get("messages") if isinstance(case.get("messages"), list) else []
    return sum(1 for m in msgs if isinstance(m, dict) and m.get("role") == "user")


def _has_custom_or_search_read_tool(case: dict, declared_tools: set[str] | None) -> bool:
    std_tools = {"web.search", "web.fetch", "doc.read", "python.run", "calc", "search", "read"}
    called: list[str] = []
    for m in case.get("messages") or []:
        if isinstance(m, dict) and m.get("role") == "assistant":
            for tc in m.get("tool_calls") or []:
                if isinstance(tc, dict) and str(tc.get("name") or "").strip():
                    called.append(str(tc["name"]).strip())
    if any((declared_tools and n in declared_tools) or n not in std_tools for n in called):
        return True
    s_idxs = [i for i, n in enumerate(called) if n in ("repo.search", "doc.search", "web.search", "search")]
    r_idxs = [i for i, n in enumerate(called) if n in ("file.read", "doc.read", "read")]
    return bool(s_idxs and r_idxs and any(r > s_idxs[0] for r in r_idxs))


def validate_batch_integrity(cases: list[dict], case_meta: list[dict]) -> None:
    """Rules that keep a batch's splits and variant families consistent (training exports too)."""
    fam_splits: dict[str, set[str]] = {}
    fam_by_cid: dict[str, str] = {}
    for c, m in zip(cases, case_meta):
        fam_splits.setdefault(m["family_id"], set()).add(m["split"])
        cid = str(c.get("case_id") or "")
        if cid and m.get("family_id"):
            fam_by_cid[cid] = m["family_id"]
    mixed_fams = [f for f, s in fam_splits.items() if len(s) > 1]
    if mixed_fams:
        raise ValueError(f"Train/evaluation leakage: family_id '{mixed_fams[0]}' appears in both splits")
    for i, (c, m) in enumerate(zip(cases, case_meta)):
        cid = str(c.get("case_id") or f"#{i + 1}")
        v_of = str(c.get("variant_of") or "").strip()
        if v_of and v_of in fam_by_cid and fam_by_cid[v_of] != m["family_id"]:
            raise ValueError(
                f"Case {cid}: variant_of '{v_of}' belongs to family '{fam_by_cid[v_of]}' != '{m['family_id']}'"
            )


def validate_batch_course_mix(
    cases: list[dict],
    case_meta: list[dict],
    stats: dict,
) -> None:
    """Enforce course-correction ratios and anti-leakage rules across an uploaded archive."""
    validate_batch_integrity(cases, case_meta)
    n = len(cases)
    splits = {m["split"] for m in case_meta}

    def _check_universal_quality() -> None:
        if n < 10:
            return
        seen_primary: dict[tuple[str, str], str] = {}
        for c in cases:
            if str(c.get("variant_of") or "").strip():
                continue
            ans_norm = " ".join(str(c.get("answer") or "").strip().lower().split())
            if not ans_norm:
                continue
            dup_key = (str(c.get("task") or ""), ans_norm)
            cid = str(c.get("case_id") or "")
            if dup_key in seen_primary:
                raise ValueError(
                    f"Duplicate (task, answer) in batch: '{cid}' repeats '{seen_primary[dup_key]}' ({dup_key[0]}) without variant_of"
                )
            seen_primary[dup_key] = cid
        lens = sorted(_final_assistant_length(c) for c in cases)
        median_len = lens[len(lens) // 2] if lens else 0
        if median_len < 75:
            raise ValueError(
                f"Final assistant replies too short (median {median_len} chars, require >=75 chars with full reasoning)"
            )

    # The intake contract (20 Dec late note) asks only for its six behaviours, so the old task and
    # skill ratios do not apply; leakage, repeats and answer length still do.
    if stats.get("intake_contract"):
        _check_universal_quality()
        return

    distinct_skills = {m["skill"] for m in case_meta if m.get("skill")}
    if splits and splits <= {"evaluation", "sealed"} and len(distinct_skills) <= 2:
        _check_universal_quality()
        return  # Single-skill evaluation panel skips training mix ratios

    if n < 10:
        return

    tag = str(stats.get("target_mix_tag") or "").strip().lower()
    if tag.startswith("wave2_"):
        _check_universal_quality()
        coding_count = sum(
            1 for c, m in zip(cases, case_meta)
            if c.get("task") in ("code.write", "code.debug") or m["skill"] == "coding_assist"
        )
        if coding_count > int(n * 0.10):
            raise ValueError(
                f"Coding drift: {coding_count}/{n} cases ({coding_count / n:.0%}) exceed 10% cap (max {int(n * 0.10)} Python-for-reasoning)"
            )
        a_chars = int(stats.get("assistant_chars") or 0)
        t_chars = int(stats.get("tool_chars") or 0)
        if a_chars + t_chars > 0 and (a_chars / (a_chars + t_chars)) < 0.28:
            raise ValueError(
                f"Assistant turn ratio too thin ({a_chars / (a_chars + t_chars):.0%}); keep doc.read concise and expand assistant reasoning (>=28%)"
            )
        if n >= 14:
            distinct_fams = {m["family_id"] for m in case_meta if m.get("family_id")}
            if len(distinct_fams) >= n:
                raise ValueError(
                    f"Family grouping required: {len(distinct_fams)}/{n} distinct family_ids (group related scenarios & variants under shared family_id)"
                )
        if tag.startswith("wave2_bangla") or tag.startswith("wave2_human_bangla"):
            bn_count = sum(1 for c in cases if c.get("language") == "bn")
            if bn_count / n < 0.70:
                raise ValueError(f"Wave 2 Bangla floor: {bn_count}/{n} cases are 'bn' (require >=70% natural Bangla)")
            mt2_count = sum(1 for c in cases if _count_user_turns(c) >= 2)
            if mt2_count / n < 0.50:
                raise ValueError(f"Wave 2 Multi-turn floor: {mt2_count}/{n} cases have >=2 user turns (require >=50%)")
            if tag in ("wave2_bangla_3turn", "wave2_human_bangla_supply"):
                mt3_count = sum(1 for c in cases if _count_user_turns(c) >= 3)
                if mt3_count / n < 0.50:
                    raise ValueError(f"Wave 2 3-turn floor: {mt3_count}/{n} cases have >=3 user turns (require >=50%)")
                clarify_count = sum(1 for c in cases if str(c.get("approach") or "") == "clarify_first")
                min_clarify = max(1, int(n * 0.10 + 0.5))
                if clarify_count < min_clarify:
                    raise ValueError(f"Wave 2 Clarification floor: {clarify_count}/{n} clarify_first cases (require >=10%, min {min_clarify})")
                decline_count = sum(
                    1 for c in cases if c.get("task") in ("abstain", "safety.injection") or str(c.get("approach") or "") == "abstain"
                )
                min_decline = max(1, int(n * 0.15 + 0.5))
                if decline_count < min_decline:
                    raise ValueError(f"Wave 2 Decline floor: {decline_count}/{n} abstain/decline cases (require >=15%, min {min_decline})")
        if tag.startswith("wave2_unfamiliar_tools") or tag.startswith("wave2_tools"):
            declared = stats.get("declared_tools")
            if not declared:
                raise ValueError("Wave 2 unfamiliar-tools batch requires declared custom_tools in manifest.json")
            tool_cases = sum(1 for c in cases if _has_custom_or_search_read_tool(c, declared))
            if tool_cases < max(1, (n * 40 + 99) // 100):
                raise ValueError(f"Wave 2 custom/search-read tool coverage too low ({tool_cases}/{n}, require >=40%)")
        return

    coding_count = sum(
        1 for c, m in zip(cases, case_meta)
        if c.get("task") in ("code.write", "code.debug") or m["skill"] == "coding_assist"
    )
    if coding_count > int(n * 0.10):
        raise ValueError(
            f"Coding drift: {coding_count}/{n} cases ({coding_count / n:.0%}) exceed 10% cap (max {int(n * 0.10)} Python-for-reasoning)"
        )

    min_math_disc = max(1, int(n * 0.15 + 0.5))
    math_count = sum(1 for c in cases if c.get("task") == "reasoning.math")
    disc_count = sum(1 for c in cases if c.get("task") == "discovery.search")
    pres_count = sum(1 for m in case_meta if m["skill"] == "presentation")
    expl_count = sum(1 for m in case_meta if m["skill"] == "explanation")
    if math_count < min_math_disc or disc_count < min_math_disc:
        raise ValueError(
            f"Batch must include >=15% reasoning.math ({math_count}/{n}, need {min_math_disc}) and >=15% discovery.search ({disc_count}/{n}, need {min_math_disc})"
        )
    if pres_count < 1 or expl_count < 1:
        raise ValueError(
            f"Batch must include >=1 'presentation' ({pres_count}) and >=1 'explanation' ({expl_count}) skill case"
        )

    noise_cases = int(stats.get("noise_cases") or 0)
    multi_ex_cases = int(stats.get("multi_exhibit_cases") or 0)
    if noise_cases / n < 0.60:
        raise ValueError(f"Source judgement regression: noise in {noise_cases}/{n} ({noise_cases / n:.0%}), require >=60%")
    if multi_ex_cases / n < 0.60:
        raise ValueError(f"Source judgement regression: >=2 exhibits in {multi_ex_cases}/{n} ({multi_ex_cases / n:.0%}), require >=60%")

    a_chars = int(stats.get("assistant_chars") or 0)
    t_chars = int(stats.get("tool_chars") or 0)
    if a_chars + t_chars > 0 and (a_chars / (a_chars + t_chars)) < 0.28:
        raise ValueError(
            f"Assistant turn ratio too thin ({a_chars / (a_chars + t_chars):.0%}); keep doc.read concise and expand assistant reasoning (>=28%)"
        )

    _check_universal_quality()

    if n >= 14:
        distinct_fams = {m["family_id"] for m in case_meta if m.get("family_id")}
        if len(distinct_fams) >= n:
            raise ValueError(
                f"Family grouping required: {len(distinct_fams)}/{n} distinct family_ids (group related scenarios & variants under shared family_id)"
            )
        mt_count = sum(1 for c in cases if _count_user_turns(c) >= 2)
        min_mt = max(1, (n * 25 + 99) // 100)
        if mt_count < min_mt:
            raise ValueError(f"Multi-turn deficit: {mt_count}/{n} cases have >=2 user turns (require >=25%, min {min_mt})")
        clarify_count = sum(1 for c in cases if str(c.get("approach") or "") == "clarify_first")
        min_clarify = max(1, int(n * 0.03 + 0.5))
        if clarify_count < min_clarify:
            raise ValueError(f"Clarifying-question deficit: {clarify_count}/{n} cases use approach 'clarify_first' (require >=3%, min {min_clarify})")
        abstain_count = sum(1 for c in cases if c.get("task") == "abstain" or str(c.get("approach") or "") == "abstain")
        min_abstain = max(1, int(n * 0.03 + 0.5))
        if abstain_count < min_abstain:
            raise ValueError(f"Justified-decline deficit: {abstain_count}/{n} abstain cases (require >=3%, min {min_abstain})")


def populate_offsets_and_grounding(case: dict, exhibit_texts: dict[str, str]) -> dict:
    """Generator helper: resolve exact char_start/char_end, ensure grounding arrays, and stamp receipts."""
    for arr_key in ("citations", "noise", "passages"):
        for item in case.get(arr_key) or []:
            if not isinstance(item, dict):
                continue
            ex_id = str(item.get("exhibit_id") or "")
            q = item.get("quote")
            txt = exhibit_texts.get(ex_id, "")
            if isinstance(q, str) and q and txt:
                pos = txt.find(q)
                if pos >= 0:
                    item["char_start"] = pos
                    item["char_end"] = pos + len(q)

    for m in case.get("messages") or []:
        if m.get("role") == "assistant":
            for tc in m.get("tool_calls") or []:
                tc_id = tc.get("id")
                tname = tc.get("name")
                args = tc.get("arguments") or {}
                if tname in ("python.run", "calc"):
                    for tm in case.get("messages") or []:
                        if tm.get("role") == "tool" and tm.get("tool_call_id") == tc_id and "execution_receipt" not in tm:
                            if tname == "calc":
                                rec = make_calc_receipt(str(args.get("expression") or ""), tool_call_id=tc_id)
                                tm["execution_receipt"] = rec
                                tm["content"] = rec["stdout"]
                            else:
                                rec = run_python_code_sandbox(str(args.get("code") or ""))
                                rec["tool_call_id"] = tc_id
                                tm["execution_receipt"] = rec
                                tm["content"] = rec["stdout"]
    return case
