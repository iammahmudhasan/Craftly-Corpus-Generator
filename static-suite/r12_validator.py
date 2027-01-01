"""Local stdlib-only validator & Python program runner for r12.1-zip/1 corpus ZIPs."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata
from urllib.parse import urlparse
import zipfile

try:
    import r12_anti_repetition
    from r12_csv_companion import csv_companion_error
    from r12_note_fields import validate_note_fields
    from r12_quote_sources import validate_quote_sources
    from r12_sealed import validate_sealed_case
    from r12_text_hygiene import validate_text_hygiene
    from r12_intake_contract import INTAKE_CONTRACT, intake_manifest_error, validate_intake_case
    from r12_own_check import validate_own_check
    import r12_grounding
    import r12_library
    import r12_reasoning
    import r12_repo_grounding
    import r12_rubric
    import r12_self_citation
    import r12_semantics
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_anti_repetition
    from r12_csv_companion import csv_companion_error
    from r12_note_fields import validate_note_fields
    from r12_quote_sources import validate_quote_sources
    from r12_sealed import validate_sealed_case
    from r12_text_hygiene import validate_text_hygiene
    from r12_intake_contract import INTAKE_CONTRACT, intake_manifest_error, validate_intake_case
    from r12_own_check import validate_own_check
    import r12_grounding
    import r12_library
    import r12_reasoning
    import r12_repo_grounding
    import r12_rubric
    import r12_self_citation
    import r12_semantics

R12_FORMAT_VERSION = "r12.1-zip/1"
MAX_R12_ZIP_BYTES = 200 * 1024 * 1024
MAX_R12_EXPANDED_BYTES = 512 * 1024 * 1024
MIN_CASES_PER_ZIP = 10
MAX_CASES_PER_ZIP = 100

STANDARD_TOOLS = frozenset({"web.search", "web.fetch", "doc.read", "doc.write", "files.write", "python.run", "calc", "search", "read"})

VALID_TASKS = frozenset({
    "research.web",
    "documents.read",
    "documents.create",
    "tools.chain",
    "code.write",
    "code.debug",
    "reasoning.math",
    "output.structured",
    "conversation.multiturn",
    "discovery.search",
    "safety.injection",
    "abstain",
})
VALID_LANGUAGES = frozenset({"en", "bn", "mixed"})
VALID_EXHIBIT_KINDS = frozenset({"document", "web_page", "table", "log"})
VALID_CHECK_TYPES = frozenset({"exact", "number", "json_schema", "program_tests", "citations"})
VALID_ROLES = frozenset({"system", "user", "assistant", "tool"})
CITATION_REQUIRED_TASKS = frozenset({"research.web", "documents.read"})
# A .csv is quoted as itself; only binary formats need a UTF-8 transcript (CORPUS-NOTE-20DEC).
DOC_NEEDS_TXT_EXTS = frozenset({".pdf", ".docx", ".xlsx"})
BENCHMARK_MARKERS = re.compile(r"\b(gsm8k|humaneval|mmlu|mbpp|hellaswag)\b", re.IGNORECASE)
EX_BRACKET_RE = re.compile(r"\[([A-Za-z0-9][A-Za-z0-9._-]{0,63})\]")
TECH_ALNUM_RE = re.compile(
    r"\b(?:[A-Za-z][A-Za-z0-9._/-]*\d[A-Za-z0-9._/-]*|\d+(?:\.\d+)?[A-Za-z][A-Za-z0-9._/-]*|(?:HTTP|TLS|SSL|ISO|IEC|IEEE|IS|ASTM|BS|EN|RFC|API|SQL|HS\s*Code|HS|ICD|SKU|PFD|INC|SOP|QC|LOT|PN|SN|REV|CL|Python|Node|React|TypeScript|Postgres|PostgreSQL|MySQL|SQLite|Redis|Docker|exit\s*code|exit_code|exit|status|line|port|tier|phase|step|draft|version|ver|sha|utf|ascii|utc|gmt|v|Section|Part|Clause|Article|Table|Annex|Appendix|Figure|Fig\.?|Form|Rule|Batch|Unit|Zone|Bay|Gate|Slot|Channel|Type|Level|Grade|Stage|Round|Attempt|Retry|Shift|Page|Pages|Row|Col|Column|Sheet|Tab|Box|Rack|Ward|Plot|Sector|No\.?|Ref|Error|Code|pH)\s*[:=#+-]?\s*\d+(?:[.:-]\d+)*)\b",
    re.IGNORECASE,
)
DOTTED_TRIPLE_RE = re.compile(r"\b\d+(?:\.\d+){2,}\b")
KNOWN_EX_PREFIX_RE = re.compile(r"^(?:e\d+|w\d+|doc\d+|ex[-_]?\d+)$", re.IGNORECASE)

SAFE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
SHA256_RE = re.compile(r"^[a-f0-9]{64}$")
CREATED_RE = re.compile(r"^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$")
PADDING_RE = re.compile(r"\badministrative\s+appendix\b", re.IGNORECASE)
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")
SAFE_EMAIL_DOMAINS = frozenset({"example.com", "example.org", "example.net", "test.local", "localhost"})
BD_MOBILE_RE = re.compile(r"(?:\+?88)?01[3-9]\d{8}\b")
NID_RE = re.compile(r"\b(?:nid|national\s+id|জাতীয়\s*পরিচয়পত্র)\s*[:#-]?\s*\d{10,17}\b", re.IGNORECASE)
FENCE_CODE_RE = re.compile(r"```[\s\S]*?```|`[^`]*`")
URL_RE = re.compile(r"https?://[^\s\"'<>]+")
UUID_RE = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.IGNORECASE)
FILE_LINE_REF_RE = re.compile(r"\b[A-Za-z0-9._/-]+\.[A-Za-z]{1,6}(?::\d+)+\b")
ISO_DATE_RE = re.compile(r"\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b")
HMS_TIME_RE = re.compile(r"\b\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b")
JSON_ARRAY_LITERAL_RE = re.compile(
    r"\[\s*(?:\{[\s\S]*?\}|(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]))+)\s*\]"
)
BANGLA_DIGIT_RE = re.compile(r"[\u09E6-\u09EF]")
ASCII_DIGIT_RE = re.compile(r"[0-9]")

TEXT_EXTS = {
    ".txt", ".md", ".json", ".jsonl", ".csv", ".tsv", ".html", ".htm",
    ".xml", ".py", ".js", ".ts", ".log", ".yaml", ".yml",
}


class R12ValidationError(ValueError):
    """Raised when an r12.1-zip/1 archive fails validation."""


def _sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def _decode_strict_text(data: bytes, label: str) -> str:
    try:
        text = data.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise R12ValidationError(f"{label}: invalid UTF-8 encoding ({exc})") from exc
    if text.startswith("\ufeff"):
        raise R12ValidationError(f"{label}: UTF-8 BOM is not allowed")
    if "\r" in text:
        raise R12ValidationError(f"{label}: CRLF line endings found (use LF only)")
    if unicodedata.normalize("NFC", text) != text:
        raise R12ValidationError(f"{label}: text is not Unicode NFC normalized (Bangla য় ড় ঢ় must be NFC)")
    return text


def _check_no_padding(text: str, label: str) -> None:
    if PADDING_RE.search(text):
        raise R12ValidationError(f'{label}: contains forbidden "Administrative appendix" template padding')
    freq: dict[str, int] = {}
    for line in text.split("\n"):
        stripped = line.strip()
        if (
            len(stripped) >= 80
            and re.search(r"[A-Za-z\u0980-\u09FF]", stripped)
            and not re.fullmatch(r"[=_\-*~#|+:\s]+", stripped)
        ):
            freq[stripped] = freq.get(stripped, 0) + 1
            if freq[stripped] >= 6:
                raise R12ValidationError(f"{label}: repeated templated boilerplate lines detected")


# Tolerances mirrored from src/features/r12/r12.intakeTolerance.ts.
_ROLE_LOCAL_RE = re.compile(
    r"^(?:info|contact|support|help|helpdesk|admin|webmaster|postmaster|hostmaster|abuse|noreply|no-reply|press|media"
    r"|office|secretariat|editor|editors|rfc-editor|iesg|iab|iana|ietf|irtf|isoc|chair|chairs|feedback|legal|privacy"
    r"|security|sales|enquiries|inquiries|registrar|library"
    r"|[a-z0-9.]+-(?:chairs|ads|request|editor|editors|announce|discuss|owner))$",
    re.IGNORECASE,
)


_LIST_DOMAIN_RE = re.compile(
    r"^(?:(?:[a-z0-9-]+\.)*(?:ietf|irtf|iana|iab|rfc-editor)\.org|(?:.+\.)?(?:invalid|example|example\.(?:com|org|net)|test|localhost))$",
    re.IGNORECASE,
)


# Public mailing lists named after their project: python-dev@python.org, public-webcrypto@w3.org.
_LIST_ADDRESS_RE = re.compile(r"^(?:ietf|python|w3c|public)-[a-z0-9-]+@(?:[a-z0-9-]+\.)+org$", re.IGNORECASE)


def _is_role_email(address: str) -> bool:
    at = address.rfind("@")
    return at > 0 and bool(_ROLE_LOCAL_RE.match(address[:at]) or _LIST_DOMAIN_RE.match(address[at + 1 :]) or _LIST_ADDRESS_RE.match(address))


def _manifest_licence(manifest: dict) -> str:
    for key in ("licence", "license"):
        v = manifest.get(key)
        if isinstance(v, str) and v.strip():
            return v.strip()
    return ""


def _same_exact_answer(answer, expected) -> bool:
    if isinstance(answer, str) and isinstance(expected, str):
        fold = lambda s: re.sub(r"\s+", " ", unicodedata.normalize("NFC", s)).strip()
        return fold(answer) == fold(expected)
    return answer == expected


def _refusal_needs_exhibit(case: dict) -> bool:
    """A hold whose search came back empty, errored or timed out opened no page to save."""
    return str(case.get("refusal_kind") or "") not in ("empty_return", "tool_error", "timeout")


def _short_json(v) -> str:
    s = json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    return s if len(s) <= 80 else s[:77] + "..."


def _check_pii(text: str, label: str) -> None:
    for m in EMAIL_RE.finditer(text):
        domain = m.group(1).lower()
        if (
            domain not in SAFE_EMAIL_DOMAINS
            and not domain.endswith(".example")
            and not domain.endswith(".test")
            and not _is_role_email(m.group(0))
        ):
            raise R12ValidationError(f"{label}: possible personal email ({m.group(0)}) — remove personal data")
    for m in BD_MOBILE_RE.finditer(text):
        digits = re.sub(r"^\+?88", "", m.group(0))
        if not re.fullmatch(r"01[3-9]0{7,8}", digits) and digits not in {"01700000000", "01800000000"}:
            raise R12ValidationError(f"{label}: possible personal phone number ({m.group(0)}) — use placeholders")
    if NID_RE.search(text):
        raise R12ValidationError(f"{label}: possible personal ID / NID number — remove personal data")


def _is_example_url(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return False
    return (
        host.endswith(".example")
        or host in {"example.com", "example.org", "example.net"}
        or host.endswith(".example.com")
        or host.endswith(".example.org")
        or host.endswith(".example.net")
    )


def _extract_declared_tools(manifest: dict) -> set[str]:
    declared: set[str] = set()
    for key in ("tools", "declared_tools", "custom_tools"):
        raw = manifest.get(key)
        if isinstance(raw, dict):
            for k in raw:
                if isinstance(k, str) and k.strip():
                    declared.add(k.strip())
        elif isinstance(raw, list):
            for item in raw:
                if isinstance(item, str) and item.strip():
                    declared.add(item.strip())
                elif isinstance(item, dict) and isinstance(item.get("name"), str) and item["name"].strip():
                    declared.add(item["name"].strip())
    return declared


def _extract_numeric_candidates(val: object) -> list[float]:
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return [float(val)]
    if isinstance(val, dict):
        for k in ("value", "answer", "total", "result", "amount", "expected"):
            if k in val:
                inner = _extract_numeric_candidates(val[k])
                if inner:
                    return inner
        return []
    if not isinstance(val, str):
        return []
    trans = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
    cleaned = EX_BRACKET_RE.sub(" ", val).translate(trans).replace(",", "").strip()
    if not cleaned:
        return []
    if re.fullmatch(r"[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", cleaned):
        return [float(cleaned)]
    out: list[float] = []
    for m in re.findall(r"[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", cleaned):
        try:
            out.append(float(m))
        except ValueError:
            pass
    return out


def _validate_standard_tool_call(cid: str, name: str, args: object, declared_tools: set[str]) -> None:
    if name not in STANDARD_TOOLS and name not in declared_tools:
        raise R12ValidationError(
            f"Case {cid}: undeclared tool '{name}' (use standard web.search/web.fetch/doc.read/doc.write/python.run/calc or declare in manifest.json)"
        )
    if not isinstance(args, dict):
        raise R12ValidationError(f"Case {cid}: tool '{name}' arguments must be a JSON object")
    if name in ("web.search", "search") and (not isinstance(args.get("query"), str) or not args["query"].strip()):
        raise R12ValidationError(f"Case {cid}: {name} requires string 'query'")
    elif name == "web.fetch" and (not isinstance(args.get("url"), str) or not args["url"].strip()):
        raise R12ValidationError(f"Case {cid}: web.fetch requires string 'url'")
    elif name == "doc.read" and (not isinstance(args.get("exhibit_id"), str) or not args["exhibit_id"].strip()):
        raise R12ValidationError(f"Case {cid}: doc.read requires string 'exhibit_id'")
    elif name == "read" and (not isinstance(args.get("doc_id"), str) or not args["doc_id"].strip()) and (not isinstance(args.get("exhibit_id"), str) or not args["exhibit_id"].strip()):
        raise R12ValidationError(f"Case {cid}: read requires string 'doc_id' or 'exhibit_id'")
    elif name == "python.run":
        code = args.get("code")
        if not isinstance(code, str) or not code.strip():
            raise R12ValidationError(f"Case {cid}: python.run requires non-empty string 'code'")
        if re.match(r"^\s*(?:python3?|pytest|pip3?)\s+", code, re.IGNORECASE):
            raise R12ValidationError(
                f"Case {cid}: python.run expects Python source code, not a shell command — use shell.run or import unittest"
            )
        if re.search(r"cwd\s*=\s*['\"]programs/", code):
            raise R12ValidationError(
                f"Case {cid}: python.run must not hardcode cwd='programs/...' (runs inside the case directory directly)"
            )
        if re.search(r"\{cid\}", code) and not re.search(r"\bcid\s*=", code):
            raise R12ValidationError(
                f"Case {cid}: python.run contains unexpanded '{{cid}}' placeholder without defining cid"
            )
    elif name == "calc" and (not isinstance(args.get("expression"), str) or not args["expression"].strip()):
        raise R12ValidationError(f"Case {cid}: calc requires string 'expression'")


_TOOL_FAIL_RE = re.compile(
    r"(error|failed|\bfail\b|exception|traceback|assertionerror|zerodivisionerror|exit[_\s=:]+[1-9]|\"exit_code\"\s*:\s*[1-9])",
    re.IGNORECASE,
)


def _is_tool_result_failure(content: str) -> bool:
    try:
        parsed = json.loads(content)
        if isinstance(parsed, dict):
            if isinstance(parsed.get("exit_code"), int) and not isinstance(parsed.get("exit_code"), bool):
                return parsed["exit_code"] != 0
            if parsed.get("error"):
                return True
            if parsed.get("valid") is False or parsed.get("feasible") is False or parsed.get("ok") is False or parsed.get("passed") is False:
                return True
    except Exception:
        pass
    has_explicit_nonzero = bool(
        re.search(r"\bexit(?:_?code)?[_\s=:]+[1-9]", content, re.IGNORECASE)
        or re.search(r"\bFAILED\s*\(", content, re.IGNORECASE)
        or re.search(r"Traceback\s*\(most recent call last\)", content, re.IGNORECASE)
    )
    if not has_explicit_nonzero and (
        re.search(r"\bexit(?:_?code)?[_\s=:]+0\b", content, re.IGNORECASE)
        or re.search(r"(?:^|\r?\n)OK(?:\s*\(exit(?:_?code)?[_\s=:]+0\))?\s*$", content, re.MULTILINE)
    ):
        return False
    return bool(_TOOL_FAIL_RE.search(content))


def _check_repo_edit_debug_loop(cid: str, task: str, ordered_events: list[tuple[str, str]]) -> None:
    if task != "code.debug":
        return
    edit_indices = [i for i, (name, _) in enumerate(ordered_events) if name == "file.edit"]
    if not edit_indices:
        return
    first_edit = edit_indices[0]
    last_edit = edit_indices[-1]
    if not any(
        name in ("shell.run", "python.run") and _is_tool_result_failure(content)
        for name, content in ordered_events[:first_edit]
    ):
        raise R12ValidationError(
            f"Case {cid}: code.debug with file.edit must first run shell.run/python.run showing the failing test/error before editing"
        )
    if not any(
        name in ("shell.run", "python.run") and not _is_tool_result_failure(content) and content.strip()
        for name, content in ordered_events[last_edit + 1 :]
    ):
        raise R12ValidationError(
            f"Case {cid}: code.debug with file.edit must re-run shell.run/python.run after the final edit and confirm passing tests"
        )


def _norm_unittest_timing(text: str) -> str:
    return re.sub(r"(Ran \d+ tests? in )\d+(?:\.\d+)?s", r"\1Ts", text.strip())


def _verify_python_run_calls(
    cid: str,
    task: str,
    ordered_call_pairs: list[tuple[dict, str]],
    members: dict[str, bytes],
    *,
    timeout_sec: int = 5,
    py_receipt_exits: dict[str, int] | None = None,
) -> None:
    py_calls = [(tc, res) for tc, res in ordered_call_pairs if tc.get("name") == "python.run"]
    if not py_calls:
        return
    has_file_edit = any(tc.get("name") == "file.edit" for tc, _ in ordered_call_pairs)
    prog_prefix = f"programs/{cid}/"
    prog_files = {k[len(prog_prefix) :]: v for k, v in members.items() if k.startswith(prog_prefix)}
    ex_prefix = f"exhibits/{cid}/"
    ex_files = {k[len(ex_prefix) :]: v for k, v in members.items() if k.startswith(ex_prefix)}

    with tempfile.TemporaryDirectory(prefix=f"r12_pyrun_{cid}_") as tmp:
        root = Path(tmp)
        for rel, data in prog_files.items():
            dest = root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        if ex_files:
            ex_dir = root / "exhibits"
            for rel, data in ex_files.items():
                dest = ex_dir / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)

        env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "PYTHONPATH": str(root)}
        for idx, (tc, rec) in enumerate(py_calls):
            try:
                parsed_err = json.loads(rec)
                if isinstance(parsed_err, dict) and "error" in parsed_err and "exit_code" not in parsed_err:
                    continue
            except Exception:
                pass
            code = str((tc.get("arguments") or {}).get("code") or "")
            proc = subprocess.run(
                [sys.executable, "-c", code],
                cwd=str(root),
                capture_output=True,
                text=True,
                timeout=timeout_sec,
                env=env,
            )
            real_combined = _norm_unittest_timing((proc.stdout or "") + "\n" + (proc.stderr or ""))
            rec_obj = None
            try:
                cand = json.loads(rec)
                if isinstance(cand, dict):
                    rec_obj = cand
            except Exception:
                rec_obj = None

            if proc.returncode != 0 and ("NameError" in proc.stderr or "SyntaxError" in proc.stderr):
                rec_exit = py_receipt_exits.get(str(tc.get("id") or "").strip()) if py_receipt_exits else None
                rec_failed = _is_tool_result_failure(rec) or (rec_exit is not None and rec_exit != 0)
                if not rec_failed:
                    raise R12ValidationError(
                        f"Case {cid}: python.run[{idx}] code crashes ({proc.stderr.splitlines()[-1][:120]}) while recorded output claims success"
                    )
                rec_err_text = rec + ("\n" + str(rec_obj.get("stdout") or "") if isinstance(rec_obj, dict) else "")
                if "NameError" not in rec_err_text and "SyntaxError" not in rec_err_text and rec_exit != proc.returncode:
                    raise R12ValidationError(
                        f"Case {cid}: python.run[{idx}] recorded error does not match actual execution ({proc.stderr.splitlines()[-1][:120]})"
                    )

            rec_exit = py_receipt_exits.get(str(tc.get("id") or "").strip()) if py_receipt_exits else None
            claims_pass = (not _is_tool_result_failure(rec)) and (rec_exit is None or rec_exit == 0)
            is_pre_edit_debug = task == "code.debug" and not claims_pass and (prog_files or has_file_edit)
            if claims_pass and proc.returncode != 0:
                raise R12ValidationError(
                    f"Case {cid}: python.run[{idx}] exited {proc.returncode} ({(proc.stderr or proc.stdout).strip()[:120]}) but recorded output claims success"
                )
            if not is_pre_edit_debug and isinstance(rec_obj, dict) and "exit_code" in rec_obj:
                if rec_obj["exit_code"] != proc.returncode:
                    raise R12ValidationError(
                        f"Case {cid}: python.run[{idx}] exit_code {rec_obj['exit_code']} != actual {proc.returncode}"
                    )
                rec_stdout = _norm_unittest_timing(str(rec_obj.get("stdout") or ""))
                if rec_stdout and not rec_stdout.startswith("...") and proc.returncode == 0 and proc.stdout.strip():
                    if rec_stdout not in real_combined and _norm_unittest_timing(proc.stdout) not in rec_stdout:
                        raise R12ValidationError(
                            f"Case {cid}: python.run[{idx}] stdout does not match real execution output"
                        )


def _strip_json_objects(text: str) -> str:
    trimmed = text.strip()
    if trimmed.startswith("{") or trimmed.startswith("["):
        try:
            parsed = json.loads(trimmed)
            if isinstance(parsed, (dict, list)):
                return " "
        except Exception:
            pass
    if "{" not in text:
        return text
    out: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        if text[i] == "{":
            k = i + 1
            while k < n and text[k].isspace():
                k += 1
            if k < n and text[k] in ('"', "}"):
                depth = 0
                in_str = False
                escaped = False
                matched_end = -1
                for j in range(i, n):
                    ch = text[j]
                    if in_str:
                        if escaped:
                            escaped = False
                        elif ch == "\\":
                            escaped = True
                        elif ch == '"':
                            in_str = False
                    else:
                        if ch == '"':
                            in_str = True
                        elif ch == "{":
                            depth += 1
                        elif ch == "}":
                            depth -= 1
                            if depth == 0:
                                matched_end = j
                                break
                if matched_end != -1:
                    try:
                        parsed = json.loads(text[i : matched_end + 1])
                        if isinstance(parsed, dict):
                            out.append(" ")
                            i = matched_end + 1
                            continue
                    except Exception:
                        pass
        out.append(text[i])
        i += 1
    return "".join(out)


def _quoted_with_digits(c: dict, ex_texts: dict[str, str]) -> "re.Pattern[str] | None":
    """The words a case quotes from its pages, where they hold letters and digits: their digits are the page's."""
    spans = c.get("answer_span")
    quotes = [
        ex_texts.get(str(s.get("exhibit_id") or "").strip(), "")[s["char_start"] : s["char_end"]]
        for s in (spans if isinstance(spans, list) else [spans])
        if isinstance(s, dict) and type(s.get("char_start")) is int and type(s.get("char_end")) is int
    ]
    for key in ("passages", "citations", "noise"):
        quotes += [q["quote"] for q in c.get(key) or [] if isinstance(q, dict) and isinstance(q.get("quote"), str)]
    kept = {q.strip() for q in quotes if len(q.strip()) <= 600 and re.search("[0-9\u09E6-\u09EF]", q) and re.search("[A-Za-z\u0985-\u09B9]", q)}
    if not kept:
        return None
    return re.compile("|".join(r"\s+".join(map(re.escape, q.split())) for q in sorted(kept, key=len, reverse=True)))


def _check_consistent_digits(prose_segments: list[str], language: str, case_id: str) -> None:
    if language == "mixed":
        return
    cleaned: list[str] = []
    for seg in prose_segments:
        s = _strip_json_objects(seg)
        s = FENCE_CODE_RE.sub(" ", s)
        s = JSON_ARRAY_LITERAL_RE.sub(" ", s)
        s = URL_RE.sub(" ", s)
        s = UUID_RE.sub(" ", s)
        s = FILE_LINE_REF_RE.sub(" ", s)
        s = ISO_DATE_RE.sub(" ", s)
        s = HMS_TIME_RE.sub(" ", s)
        s = EX_BRACKET_RE.sub(" ", s)
        s = TECH_ALNUM_RE.sub(" ", s)
        s = DOTTED_TRIPLE_RE.sub(" ", s)
        cleaned.append(s)
    prose = " ".join(cleaned)
    bn_m = re.search(r"[\u09E6-\u09EF]+", prose)
    asc_m = re.search(r"[0-9]+(?:\.[0-9]+)?", prose)
    if bn_m and asc_m:
        raise R12ValidationError(
            f'Case {case_id}: inconsistent numerals in prose (mixes Bangla "{bn_m.group(0)}" and Western "{asc_m.group(0)}")'
        )


def _validate_simple_json_schema(value: object, schema: dict, path: str = "$") -> str | None:
    expected = schema.get("type")
    if expected == "object" and not isinstance(value, dict):
        return f"{path} expected object"
    if expected == "array" and not isinstance(value, list):
        return f"{path} expected array"
    if expected == "string" and not isinstance(value, str):
        return f"{path} expected string"
    if expected == "number" and (isinstance(value, bool) or not isinstance(value, (int, float))):
        return f"{path} expected number"
    if expected == "integer" and (isinstance(value, bool) or not isinstance(value, int)):
        return f"{path} expected integer"
    if expected == "boolean" and not isinstance(value, bool):
        return f"{path} expected boolean"

    if "enum" in schema and isinstance(schema["enum"], list) and value not in schema["enum"]:
        return f"{path} value not in enum"

    if isinstance(value, dict):
        for req in schema.get("required", []) or []:
            if isinstance(req, str) and req not in value:
                return f"{path}.{req} missing required field"
        props = schema.get("properties")
        if isinstance(props, dict):
            for k, prop_schema in props.items():
                if k in value and isinstance(prop_schema, dict):
                    err = _validate_simple_json_schema(value[k], prop_schema, f"{path}.{k}")
                    if err:
                        return err
    elif isinstance(value, list):
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            for idx, item in enumerate(value):
                err = _validate_simple_json_schema(item, item_schema, f"{path}[{idx}]")
                if err:
                    return err
    return None


def _read_zip_members(raw: bytes, max_bytes: int = MAX_R12_ZIP_BYTES) -> tuple[dict[str, bytes], str | None]:
    if len(raw) == 0 or len(raw) > max_bytes:
        raise R12ValidationError(f"ZIP size {len(raw)} bytes outside allowed 1..{max_bytes} bytes")
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw), "r")
    except zipfile.BadZipFile as exc:
        raise R12ValidationError(f"Invalid .zip archive: {exc}") from exc

    members: dict[str, bytes] = {}
    total_expanded = 0
    with zf:
        for info in zf.infolist():
            mode = (info.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                raise R12ValidationError(f"Symlink entry forbidden: {info.filename}")
            if info.is_dir():
                continue
            name = info.filename.lstrip("/")
            if not name or "\\" in name or any(part in ("", ".", "..") for part in name.split("/")):
                raise R12ValidationError(f"Unsafe ZIP entry path: {info.filename}")
            total_expanded += info.file_size
            if total_expanded > MAX_R12_EXPANDED_BYTES:
                raise R12ValidationError("Expanded ZIP exceeds 64 MiB limit")
            if name in members:
                raise R12ValidationError(f"Duplicate ZIP member: {name}")
            members[name] = zf.read(info.filename)

    if not members:
        raise R12ValidationError("Empty ZIP archive")

    wrapper_prefix: str | None = None
    if "manifest.json" not in members and "MANIFEST.json" not in members:
        candidates = [k for k in members if k.endswith("/manifest.json")]
        if len(candidates) == 1:
            prefix = candidates[0][: -len("manifest.json")]
            if all(k.startswith(prefix) for k in members):
                wrapper_prefix = prefix.rstrip("/")
                members = {k[len(prefix):]: v for k, v in members.items()}

    return members, wrapper_prefix


def _run_case_programs(
    case_id: str,
    members: dict[str, bytes],
    answer: object,
    check_obj: dict,
    timeout_sec: int = 10,
    task: str = "",
) -> None:
    prog_prefix = f"programs/{case_id}/"
    prog_files = {k[len(prog_prefix):]: v for k, v in members.items() if k.startswith(prog_prefix)}
    if not prog_files:
        raise R12ValidationError(f"Case {case_id}: check.type='program_tests' requires files under {prog_prefix}")

    ex_prefix = f"exhibits/{case_id}/"
    ex_files = {k[len(ex_prefix):]: v for k, v in members.items() if k.startswith(ex_prefix)}

    with tempfile.TemporaryDirectory(prefix=f"r12_{case_id}_") as tmp:
        root = Path(tmp)
        for rel, data in prog_files.items():
            dest = root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        if ex_files:
            ex_dir = root / "exhibits"
            for rel, data in ex_files.items():
                dest = ex_dir / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)

        py_files = sorted(p for p in prog_files if p.endswith(".py"))
        test_files = [
            p for p in py_files
            if Path(p).name.startswith("test_") or Path(p).name.endswith("_test.py") or Path(p).name == "tests.py"
        ]
        if not py_files:
            raise R12ValidationError(f"Case {case_id}: no .py files found under {prog_prefix}")

        env = {"PATH": os.environ.get("PATH", ""), "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1", "PYTHONPATH": str(root)}
        if test_files:
            for tf in test_files:
                proc = subprocess.run(
                    [sys.executable, tf],
                    cwd=str(root),
                    capture_output=True,
                    text=True,
                    timeout=timeout_sec,
                    env=env,
                )
                if proc.returncode != 0:
                    stderr = (proc.stderr or proc.stdout or "").strip().replace("\n", " ")[:240]
                    raise R12ValidationError(f"Case {case_id}: program test '{tf}' failed (exit {proc.returncode}): {stderr}")
        else:
            if isinstance(check_obj.get("entrypoint"), str):
                entrypoint = check_obj["entrypoint"]
            elif task == "discovery.search":
                attempt_files = sorted(f for f in py_files if Path(f).name.startswith("attempt"))
                checker_files = [f for f in py_files if Path(f).name == "checker.py"]
                entrypoint = attempt_files[-1] if attempt_files else (checker_files[0] if checker_files else py_files[0])
            else:
                entrypoint = py_files[0]
            if entrypoint not in prog_files:
                raise R12ValidationError(f"Case {case_id}: program entrypoint '{entrypoint}' not found")
            proc = subprocess.run(
                [sys.executable, entrypoint],
                cwd=str(root),
                capture_output=True,
                text=True,
                timeout=timeout_sec,
                env=env,
            )
            if proc.returncode != 0:
                stderr = (proc.stderr or proc.stdout or "").strip().replace("\n", " ")[:240]
                raise R12ValidationError(f"Case {case_id}: program '{entrypoint}' exited {proc.returncode}: {stderr}")
            expected_out = check_obj.get("expected_stdout", check_obj.get("expected"))
            if isinstance(expected_out, str) and proc.stdout.strip() != expected_out.strip():
                raise R12ValidationError(
                    f"Case {case_id}: program stdout did not match expected output"
                )
        if task == "discovery.search" and check_obj.get("_witness") is not None:
            checker_rel = next((f for f in py_files if Path(f).name == "checker.py"), None)
            if checker_rel:
                w_proc = subprocess.run(
                    [sys.executable, checker_rel],
                    input=json.dumps(check_obj["_witness"], ensure_ascii=False),
                    cwd=str(root),
                    capture_output=True,
                    text=True,
                    timeout=timeout_sec,
                    env=env,
                )
                if w_proc.returncode != 0:
                    raise R12ValidationError(f"Case {case_id}: checker.py witness verification failed (exit {w_proc.returncode})")
                w_out = w_proc.stdout.strip()
                if w_out:
                    try:
                        w_parsed = json.loads(w_out)
                    except json.JSONDecodeError as exc:
                        raise R12ValidationError(f"Case {case_id}: checker.py witness stdout must be JSON") from exc
                    if not isinstance(w_parsed, dict) or w_parsed.get("feasible") is not True or not isinstance(w_parsed.get("score"), (int, float)):
                        raise R12ValidationError(f"Case {case_id}: witness failed checker feasibility ({w_parsed!r})")
                    exp_num = _extract_numeric_candidates(answer)
                    if exp_num and abs(float(w_parsed["score"]) - exp_num[0]) > max(1e-6, abs(exp_num[0]) * 1e-6):
                        raise R12ValidationError(
                            f"Case {case_id}: witness checker score {w_parsed['score']} != answer {exp_num[0]}"
                        )


def validate_r12_zip_bytes(
    raw: bytes,
    *,
    max_bytes: int = MAX_R12_ZIP_BYTES,
    run_programs: bool = True,
    program_timeout_sec: int = 10,
    require_tool_reasoning: bool = True,
    require_repo_grounding: bool = True,
    require_course_correction: bool = True,
    training_mode: bool = False,
) -> dict:
    """Validate an r12.1-zip/1 archive in bytes and return structured report.

    training_mode (training exporters only, never the upload gate) keeps every per-case
    check but skips the batch-composition rules a contributor must meet when uploading
    (case-count range, skill/approach mix, batch tool-reasoning share) and accepts the
    unreviewed_legacy review marker that r12_legacy_backfill.py writes.
    """
    try:
        members, wrapper_prefix = _read_zip_members(raw, max_bytes=max_bytes)

        if "MANIFEST.json" in members and "manifest.json" not in members:
            raise R12ValidationError("Legacy V21 format (MANIFEST.json) is not allowed — use r12.1-zip/1")
        if "manifest.json" not in members:
            raise R12ValidationError("Missing required root file: manifest.json")
        if "cases.jsonl" not in members:
            raise R12ValidationError("Missing required root file: cases.jsonl")

        manifest_text = _decode_strict_text(members["manifest.json"], "manifest.json")
        try:
            manifest = json.loads(manifest_text)
        except json.JSONDecodeError as exc:
            raise R12ValidationError(f"manifest.json is invalid JSON: {exc}") from exc
        if not isinstance(manifest, dict):
            raise R12ValidationError("manifest.json must be a JSON object")
        if manifest.get("format_version") != R12_FORMAT_VERSION:
            raise R12ValidationError(
                f"Unsupported format_version '{manifest.get('format_version')}' (expected '{R12_FORMAT_VERSION}')"
            )
        contract_err = intake_manifest_error(manifest)
        if contract_err:
            raise R12ValidationError(contract_err)
        intake_declared = manifest.get("contract") == INTAKE_CONTRACT

        batch_id = str(manifest.get("batch_id") or "").strip()
        if not SAFE_ID_RE.fullmatch(batch_id):
            raise R12ValidationError("manifest.json: invalid or missing batch_id")
        if wrapper_prefix and wrapper_prefix != batch_id:
            raise R12ValidationError(f"Wrapper folder '{wrapper_prefix}' must match batch_id '{batch_id}'")

        created = str(manifest.get("created") or manifest.get("created_at") or "").strip()
        if not CREATED_RE.fullmatch(created):
            raise R12ValidationError("manifest.json: invalid or missing created date")

        authors = manifest.get("authors")
        if not isinstance(authors, list) or not authors or any(not isinstance(a, str) or not a.strip() for a in authors):
            raise R12ValidationError("manifest.json: authors must be a non-empty list of pseudonyms")

        tools_used = manifest.get("tools_used")
        if not isinstance(tools_used, list) or any(
            not isinstance(t, dict)
            or not isinstance(t.get("name"), str) or not t["name"].strip()
            or not isinstance(t.get("purpose"), str) or not t["purpose"].strip()
            for t in tools_used
        ):
            raise R12ValidationError("manifest.json: tools_used items must contain {name, purpose} strings")

        if not _manifest_licence(manifest):
            raise R12ValidationError(
                'manifest.json: missing licence string (add "licence": "craftly-team" for your own work, '
                "or the open licence of the sources)"
            )
        m_mix = str(manifest.get("target_mix_tag") or "").strip()
        if require_course_correction:
            m_rights = str(manifest.get("rights_status") or "").strip()
            if not m_rights or r12_grounding.PLACEHOLDER_RIGHTS_RE.match(m_rights):
                raise R12ValidationError(
                    "manifest.json: rights_status must be filled (not empty or 'pending review'; use 'cleared_original_work', or 'cleared_original_and_open_seed' when a case uses a real page)"
                )
            if not m_mix:
                raise R12ValidationError(
                    "manifest.json: target_mix_tag is required (use \"r12.5-intake\")"
                )
            if any(r12_grounding.PLACEHOLDER_TOOL_NAME_RE.match(str(t.get("name") or "").strip()) for t in tools_used):
                raise R12ValidationError(
                    "manifest.json: tools_used must name real drafting tool(s) (e.g. gemini-2.5-pro, claude-sonnet), not 'Developed by Craftly's Development Team'"
                )

        case_count = manifest.get("case_count")
        min_cases = 1 if training_mode else MIN_CASES_PER_ZIP
        if type(case_count) is not int or case_count < min_cases or case_count > MAX_CASES_PER_ZIP:
            raise R12ValidationError(
                f"manifest.json: case_count must be {min_cases}-{MAX_CASES_PER_ZIP} cases per zip"
            )
        if BENCHMARK_MARKERS.search(_manifest_licence(manifest)):
            raise R12ValidationError("manifest.json: benchmark dataset licences are forbidden")
        declared_tools = _extract_declared_tools(manifest)

        hash_map = manifest.get("sha256")
        if not isinstance(hash_map, dict):
            hash_map = manifest.get("file_sha256")
        if not isinstance(hash_map, dict):
            raise R12ValidationError("manifest.json: missing sha256 object")

        for path, data in members.items():
            if path == "manifest.json":
                continue
            expected_hex = hash_map.get(path)
            if not isinstance(expected_hex, str) or not SHA256_RE.fullmatch(expected_hex.lower()):
                raise R12ValidationError(f"manifest.json: missing or invalid sha256 for {path}")
            if _sha256_hex(data) != expected_hex.lower():
                raise R12ValidationError(f"manifest.json: sha256 mismatch for {path}")
        for listed in hash_map:
            if listed != "manifest.json" and listed not in members:
                raise R12ValidationError(f"manifest.json: lists sha256 for missing file {listed} (build the manifest last, from the files that are in the ZIP)")

        cases_text = _decode_strict_text(members["cases.jsonl"], "cases.jsonl")
        lines = [ln for ln in cases_text.split("\n") if ln.strip()]
        if len(lines) != case_count:
            raise R12ValidationError(f"manifest.json case_count ({case_count}) != cases.jsonl lines ({len(lines)})")

        parsed_cases: list[dict] = []
        case_id_set: set[str] = set()
        for idx, line in enumerate(lines, start=1):
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as exc:
                raise R12ValidationError(f"cases.jsonl line {idx}: invalid JSON ({exc})") from exc
            if not isinstance(obj, dict):
                raise R12ValidationError(f"cases.jsonl line {idx}: must be a JSON object")
            cid = str(obj.get("case_id") or "").strip()
            if not SAFE_ID_RE.fullmatch(cid):
                raise R12ValidationError(f"cases.jsonl line {idx}: invalid or missing case_id")
            if cid in case_id_set:
                raise R12ValidationError(f"cases.jsonl: duplicate case_id '{cid}'")
            case_id_set.add(cid)
            parsed_cases.append(obj)

        for path, data in members.items():
            if path in ("manifest.json", "cases.jsonl", "scorer_only.jsonl") or path.startswith("library/") or path.startswith("scorer/"):
                continue
            parts = path.split("/")
            if len(parts) < 3 or parts[0] not in ("exhibits", "programs") or parts[1] not in case_id_set:
                raise R12ValidationError(f"Unexpected file outside r12.1-zip/1 layout: {path} (no case in cases.jsonl has that id: when you drop a case, delete its files and their lines in manifest.json too)")
            if Path(path).suffix.lower() in TEXT_EXTS:
                txt = _decode_strict_text(data, path)
                if parts[0] == "exhibits":
                    _check_no_padding(txt, path)
                    _check_pii(txt, path)
        try:
            lib_store = r12_library.validate_library_archive_store(
                members,
                text_exts=TEXT_EXTS,
                check_no_padding=_check_no_padding,
                check_pii=_check_pii,
            )
        except ValueError as lib_exc:
            raise R12ValidationError(str(lib_exc)) from lib_exc

        tasks: dict[str, int] = {}
        languages: dict[str, int] = {}
        difficulties: dict[str, int] = {}
        multiturn_10plus = 0
        tools_chain_count = 0
        tools_with_recovery = 0
        noise_cases = 0
        noise_late_correction = 0
        program_test_cases = 0
        long_doc_cases = 0
        repo_agent_cases = 0
        repo_grounded_cases = 0
        frontier_32k_cases = 0
        multi_exhibit_cases = 0
        multi_exhibit_2plus_cases = 0
        max_exhibit_chars = 0
        multi_file_repo_cases = 0
        max_repo_files = 0
        open_license_cases = 0
        rubric_cases = 0
        grounding_cases = 0
        receipt_verified_cases = 0
        presentation_cases = 0
        explanation_cases = 0
        assistant_chars = 0
        tool_chars = 0
        unique_families: set[str] = set()
        case_meta_list: list[dict] = []
        semantic_signals: list[dict] = []
        unique_system_prompts: set[str] = set()
        total_tool_turns = 0
        reasoned_tool_turns = 0
        tool_reasoning_cases = 0
        case_hashes: list[str] = []
        open_web_urls: list[str] = []

        for c in parsed_cases:
            cid = str(c["case_id"]).strip()
            task = str(c.get("task") or "").strip()
            if task not in VALID_TASKS:
                raise R12ValidationError(f"Case {cid}: invalid task '{task}'")
            tasks[task] = tasks.get(task, 0) + 1

            language = str(c.get("language") or "").strip()
            if language not in VALID_LANGUAGES:
                raise R12ValidationError(f"Case {cid}: invalid language '{language}'")
            languages[language] = languages.get(language, 0) + 1

            difficulty = c.get("difficulty")
            if type(difficulty) is not int or not (1 <= difficulty <= 5):
                raise R12ValidationError(f"Case {cid}: difficulty must be int 1-5")
            difficulties[str(difficulty)] = difficulties.get(str(difficulty), 0) + 1

            v_of = c.get("variant_of")
            if v_of is not None:
                if not isinstance(v_of, str) or not SAFE_ID_RE.fullmatch(v_of.strip()) or v_of.strip() == cid:
                    raise R12ValidationError(f"Case {cid}: invalid variant_of")

            messages = c.get("messages")
            if not isinstance(messages, list) or not messages:
                raise R12ValidationError(f"Case {cid}: messages must be non-empty list")

            prose_segments: list[str] = []
            has_tool_call = False
            has_tool_failure = False
            has_repo_agent_tool = False
            tool_calls_by_id: dict[str, dict] = {}
            tool_results_list: list[tuple[str, str]] = []
            ordered_events: list[tuple[str, str]] = []
            ordered_call_pairs: list[tuple[dict, str]] = []
            py_receipt_exits: dict[str, int] = {}
            last_assistant_text = ""

            for mi, m in enumerate(messages):
                if not isinstance(m, dict) or m.get("role") not in VALID_ROLES:
                    raise R12ValidationError(f"Case {cid}: invalid message role at {mi}")
                content = m.get("content")
                if not isinstance(content, str) and not (m["role"] == "assistant" and isinstance(m.get("tool_calls"), list)):
                    raise R12ValidationError(f"Case {cid}: message {mi} missing content")
                if isinstance(content, str):
                    _check_pii(content, f"Case {cid} message[{mi}]")
                    if BENCHMARK_MARKERS.search(content):
                        raise R12ValidationError(f"Case {cid}: benchmark source reference forbidden")
                    if m["role"] in ("user", "assistant"):
                        prose_segments.append(content)
                        if m["role"] == "assistant" and content.strip():
                            last_assistant_text = content
                    elif m["role"] == "system" and content.strip():
                        unique_system_prompts.add(content.strip()[:80])
                    if m["role"] == "tool" and re.search(r"(error|failed|exception|timeout|retry|not found|not_found|blocked|unavailable)", content, re.I):
                        has_tool_failure = True
                if "reasoning_content" in m and m["reasoning_content"] is not None:
                    rc = m["reasoning_content"]
                    if not isinstance(rc, str):
                        raise R12ValidationError(f"Case {cid}: message {mi} reasoning_content must be string")
                    _check_pii(rc, f"Case {cid} message[{mi}].reasoning_content")
                    if BENCHMARK_MARKERS.search(rc):
                        raise R12ValidationError(f"Case {cid}: benchmark source reference forbidden")
                    if m["role"] == "assistant":
                        prose_segments.append(rc)
                if "tool_calls" in m and m["tool_calls"] is not None:
                    tcs = m["tool_calls"]
                    if not isinstance(tcs, list):
                        raise R12ValidationError(f"Case {cid}: tool_calls must be a list")
                    for tc in tcs:
                        if not isinstance(tc, dict) or not isinstance(tc.get("id"), str) or not isinstance(tc.get("name"), str):
                            raise R12ValidationError(f"Case {cid}: invalid tool_call entry in message {mi}")
                        _validate_standard_tool_call(cid, tc["name"], tc.get("arguments"), declared_tools)
                        tool_calls_by_id[tc["id"]] = tc
                        if tc["name"] in ("repo.search", "file.read", "file.edit", "shell.run"):
                            has_repo_agent_tool = True
                        has_tool_call = True
                if m["role"] == "tool":
                    tc_id = m.get("tool_call_id")
                    if not isinstance(tc_id, str) or not tc_id.strip():
                        raise R12ValidationError(f"Case {cid}: tool message {mi} missing tool_call_id")
                    rec_meta = m.get("execution_receipt")
                    if isinstance(rec_meta, dict) and type(rec_meta.get("exit_code")) is int:
                        py_receipt_exits[tc_id.strip()] = int(rec_meta["exit_code"])
                    if isinstance(content, str):
                        tool_results_list.append((tc_id.strip(), content))
                        matched_tc = tool_calls_by_id.get(tc_id.strip())
                        if matched_tc is not None:
                            ordered_events.append((str(matched_tc.get("name") or ""), content))
                            ordered_call_pairs.append((matched_tc, content))

            if has_repo_agent_tool:
                repo_agent_cases += 1
            _check_repo_edit_debug_loop(cid, task, ordered_events)
            repo_err, is_repo_grounded = r12_repo_grounding.verify_repo_execution_grounding(
                cid,
                task,
                ordered_call_pairs,
                members,
                replay_python_tests=run_programs,
                timeout_sec=min(5, program_timeout_sec),
            )
            if is_repo_grounded:
                repo_grounded_cases += 1
            if require_repo_grounding and repo_err:
                raise R12ValidationError(repo_err)
            case_reasoning = r12_reasoning.inspect_case_tool_reasoning(messages)
            total_tool_turns += case_reasoning["turn_count"]
            reasoned_tool_turns += case_reasoning["reasoned_turn_count"]
            if case_reasoning["reasoned_turn_count"] > 0:
                tool_reasoning_cases += 1
            if require_tool_reasoning:
                r_err = r12_reasoning.validate_case_tool_reasoning(cid, task, case_reasoning)
                if r_err:
                    raise R12ValidationError(r_err)
            if run_programs:
                _verify_python_run_calls(
                    cid,
                    task,
                    ordered_call_pairs,
                    members,
                    timeout_sec=min(5, program_timeout_sec),
                    py_receipt_exits=py_receipt_exits,
                )

            conv_turns = sum(1 for m in messages if m.get("role") in ("user", "assistant"))
            if task == "conversation.multiturn" and conv_turns >= 10:
                multiturn_10plus += 1
            if task == "tools.chain":
                if not has_tool_call:
                    raise R12ValidationError(f"Case {cid}: tools.chain requires tool_calls")
                tools_chain_count += 1
                if has_tool_failure:
                    tools_with_recovery += 1

            exhibits = c.get("exhibits")
            if not isinstance(exhibits, list):
                raise R12ValidationError(f"Case {cid}: exhibits must be a list")
            if (task == "safety.injection" or (task == "abstain" and _refusal_needs_exhibit(c))) and not exhibits:
                raise R12ValidationError(f"Case {cid}: task '{task}' requires at least one exhibit")
            exhibit_texts: dict[str, str] = {}
            exhibit_urls: dict[str, str] = {}
            exhibit_hashes: list[str] = []
            has_long_doc = False
            user_turns = max(1, sum(1 for m in messages if m.get("role") == "user"))

            for ex in exhibits:
                if not isinstance(ex, dict):
                    raise R12ValidationError(f"Case {cid}: invalid exhibit entry")
                ex_id = str(ex.get("exhibit_id") or "").strip()
                kind = str(ex.get("kind") or "").strip()
                lib_doc_id = str(ex.get("doc_id") or "").strip()
                lib_entry = lib_store["docs_by_id"].get(lib_doc_id) if lib_doc_id else None
                if lib_doc_id and not lib_entry:
                    raise R12ValidationError(f"Case {cid}: exhibit '{ex_id}' references unknown library doc_id '{lib_doc_id}'")
                if lib_entry and ex.get("invented") is not True:
                    # As the website does (r12.libraryFields.ts): a shared page brings its source with it.
                    for key, source in (("source_url", "source_url"), ("licence", "licence"), ("retrieved_at", "first_public_at")):
                        if not ex.get(key) and lib_entry.get(source):
                            ex[key] = lib_entry[source]
                ex_path = str(ex.get("path") or (lib_entry.get("path") if lib_entry else "") or "").strip()
                if lib_entry and ex_path not in members:
                    # A doc_id exhibit is read from the shared library when its own path is not shipped.
                    ex_path = str(lib_entry.get("path") or "").strip()
                if not SAFE_ID_RE.fullmatch(ex_id):
                    raise R12ValidationError(f"Case {cid}: invalid exhibit_id")
                if ex_id in exhibit_texts:
                    raise R12ValidationError(f"Case {cid}: duplicate exhibit_id '{ex_id}'")
                if kind not in VALID_EXHIBIT_KINDS:
                    raise R12ValidationError(f"Case {cid}: invalid exhibit kind '{kind}'")
                if not lib_entry and (not ex_path.startswith(f"exhibits/{cid}/") or ex_path not in members):
                    raise R12ValidationError(f"Case {cid}: exhibit missing at {ex_path}")
                if lib_entry and (not ex_path.startswith(("library/", f"exhibits/{cid}/")) or ex_path not in members):
                    raise R12ValidationError(f"Case {cid}: library exhibit '{ex_id}' missing file at {ex_path}")
                fvt = ex.get("first_visible_turn")
                # null = not on screen until a tool shows it (a web.fetch page); the upload gate replays the rest.
                if fvt is not None and (type(fvt) is not int or fvt < 1 or fvt > user_turns):
                    raise R12ValidationError(f"Case {cid}: exhibit '{ex_id}' needs first_visible_turn null or an integer in 1..{user_turns}")
                src_url = ex.get("source_url")
                if src_url is not None and (not isinstance(src_url, str) or not src_url.strip()):
                    src_url = None
                if not src_url and lib_entry and isinstance(lib_entry.get("source_url"), str):
                    src_url = lib_entry["source_url"].strip()
                eff_licence = str(ex.get("licence") or (lib_entry.get("licence") if lib_entry else "") or "").strip()
                eff_retr = str(ex.get("retrieved_at") or (lib_entry.get("first_public_at") if lib_entry else "") or "").strip()
                if src_url and not eff_licence and ex.get("invented") is not True:
                    raise R12ValidationError(f"Case {cid}: exhibit '{ex_id}' has source_url without licence")
                if src_url and BENCHMARK_MARKERS.search(src_url):
                    raise R12ValidationError(f"Case {cid}: exhibit '{ex_id}' references forbidden benchmark URL")
                is_invented = ex.get("invented") is True
                if is_invented and src_url and not _is_example_url(src_url):
                    raise R12ValidationError(f"Case {cid}: invented exhibit '{ex_id}' URL must use .example domain")
                if not is_invented:
                    if src_url and _is_example_url(src_url):
                        raise R12ValidationError(f"Case {cid}: .example exhibit '{ex_id}' must set invented: true")
                    if not src_url or not eff_retr or not eff_licence:
                        raise R12ValidationError(f"Case {cid}: non-invented exhibit '{ex_id}' requires source_url, retrieved_at, and licence")

                ex_bytes = members[ex_path]
                exhibit_hashes.append(_sha256_hex(ex_bytes))
                if src_url:
                    exhibit_urls[src_url] = ex_id

                ext = Path(ex_path).suffix.lower()
                allowed_prefix = "library/" if lib_entry else f"exhibits/{cid}/"
                if ext in DOC_NEEDS_TXT_EXTS:
                    txt_candidate = str(ex.get("text_path") or "").strip()
                    stem_txt = str(Path(ex_path).with_suffix(".txt"))
                    append_txt = f"{ex_path}.txt"
                    chosen_txt = next((p for p in (txt_candidate, stem_txt, append_txt) if p and p in members and p.startswith(allowed_prefix)), None)
                    if not chosen_txt:
                        raise R12ValidationError(f"Case {cid}: exhibit '{ex_id}' ({ext}) requires a companion UTF-8 .txt file")
                    txt_dec = members[chosen_txt].decode("utf-8", errors="strict")
                    rep_err = r12_anti_repetition.check_anti_repetition_exhibit(cid, ex_id, txt_dec, ".txt", real_page=not is_invented)
                    if rep_err:
                        raise R12ValidationError(rep_err)
                    exhibit_texts[ex_id] = txt_dec
                    if len(txt_dec) >= 15000 or len(re.findall(r"(?:\[Page\s+\d+\]|^===\s*Page\s+\d+)", txt_dec, re.I | re.M)) >= 40:
                        has_long_doc = True
                else:
                    try:
                        txt_dec = ex_bytes.decode("utf-8", errors="strict")
                        csv_err = csv_companion_error(cid, ex_id, ex_path, ex.get("text_path"), allowed_prefix, txt_dec, members) if ext == ".csv" else None
                        if csv_err:
                            raise R12ValidationError(csv_err)
                        rep_err = r12_anti_repetition.check_anti_repetition_exhibit(cid, ex_id, txt_dec, ext, real_page=not is_invented)
                        if rep_err:
                            raise R12ValidationError(rep_err)
                        exhibit_texts[ex_id] = txt_dec
                        if len(txt_dec) >= 15000 or len(re.findall(r"(?:\[Page\s+\d+\]|^===\s*Page\s+\d+)", txt_dec, re.I | re.M)) >= 40:
                            has_long_doc = True
                    except UnicodeDecodeError:
                        exhibit_texts[ex_id] = ""
            for lref in c.get("library_refs") or []:
                l_doc_id = lref.strip() if isinstance(lref, str) else str((lref or {}).get("doc_id") or "").strip()
                if l_doc_id and l_doc_id not in exhibit_texts and l_doc_id in lib_store["doc_texts"]:
                    exhibit_texts[l_doc_id] = lib_store["doc_texts"][l_doc_id]
            if has_long_doc:
                long_doc_cases += 1
            case_ex_chars = sum(len(v) for v in exhibit_texts.values())
            case_max_pages = max((len(re.findall(r"(?:\[Page\s+\d+\]|^===\s*Page\s+\d+)", v, re.I | re.M)) for v in exhibit_texts.values()), default=0)
            if case_ex_chars > max_exhibit_chars:
                max_exhibit_chars = case_ex_chars
            if case_ex_chars >= 90_000 or case_max_pages >= 100:
                frontier_32k_cases += 1
            if len(exhibits) >= 3:
                multi_exhibit_cases += 1
            if len(exhibits) >= 2:
                multi_exhibit_2plus_cases += 1
            case_prog_count = sum(1 for k in members if k.startswith(f"programs/{cid}/"))
            if case_prog_count > max_repo_files:
                max_repo_files = case_prog_count
            if case_prog_count >= 15:
                multi_file_repo_cases += 1
            prog_rep_err = r12_anti_repetition.check_anti_repetition_programs(cid, members)
            if prog_rep_err:
                raise R12ValidationError(prog_rep_err)
            for ex in exhibits:
                if isinstance(ex, dict) and ex.get("invented") is False and isinstance(ex.get("source_url"), str) and ex["source_url"].strip():
                    open_web_urls.append(ex["source_url"].strip())
            if any(
                isinstance(ex, dict)
                and ex.get("invented") is False
                and isinstance(ex.get("licence"), str)
                and ex["licence"].strip()
                and ex["licence"].strip().lower() != "craftly-team"
                for ex in exhibits
            ):
                open_license_cases += 1

            # Verify non-error tool outputs match declared exhibits
            for tc_id, t_content in tool_results_list:
                tc = tool_calls_by_id.get(tc_id)
                if not tc:
                    continue
                t_name = tc.get("name")
                t_args = tc.get("arguments") or {}
                is_err_json = False
                parsed_t = None
                try:
                    parsed_t = json.loads(t_content)
                    if isinstance(parsed_t, dict) and "error" in parsed_t:
                        is_err_json = True
                except Exception:
                    parsed_t = None
                if is_err_json:
                    continue
                # An empty return ("", [], {} or {"results": []}; intake status "none") found nothing to match.
                vals_t = list(parsed_t.values()) if isinstance(parsed_t, dict) else []
                if t_content.strip() in ("", "[]", "{}") or (len(vals_t) == 1 and vals_t[0] == []):
                    continue
                if t_name == "doc.read":
                    target_ex = str(t_args.get("exhibit_id") or "").strip()
                    if target_ex not in exhibit_texts:
                        raise R12ValidationError(f"Case {cid}: doc.read references unknown exhibit_id '{target_ex}'")
                    if exhibit_texts[target_ex] and t_content.strip() and t_content.strip() not in exhibit_texts[target_ex]:
                        raise R12ValidationError(f"Case {cid}: doc.read result does not match exhibit '{target_ex}'")
                elif t_name == "read":
                    target_doc = str(t_args.get("doc_id") or t_args.get("exhibit_id") or "").strip()
                    doc_txt = lib_store["doc_texts"].get(target_doc)
                    if doc_txt is None:
                        doc_txt = exhibit_texts.get(target_doc)
                    if doc_txt is None:
                        raise R12ValidationError(f"Case {cid}: read references unknown doc_id/exhibit_id '{target_doc}'")
                    if doc_txt and t_content.strip() and t_content.strip() not in doc_txt:
                        raise R12ValidationError(f"Case {cid}: read result does not match document '{target_doc}'")
                elif t_name == "search":
                    list_val = parsed_t if isinstance(parsed_t, list) else (parsed_t.get("results") if isinstance(parsed_t, dict) else None)
                    if not isinstance(list_val, list):
                        raise R12ValidationError(f"Case {cid}: search tool result must be list or {{results: [...]}}")
                elif t_name == "web.fetch":
                    target_url = str(t_args.get("url") or "").strip()
                    mapped_ex = exhibit_urls.get(target_url)
                    if not mapped_ex:
                        raise R12ValidationError(f"Case {cid}: web.fetch URL '{target_url}' missing from exhibits")
                    if exhibit_texts[mapped_ex] and t_content.strip() and t_content.strip() not in exhibit_texts[mapped_ex]:
                        raise R12ValidationError(f"Case {cid}: web.fetch result does not match exhibit '{mapped_ex}'")
                elif t_name == "web.search":
                    if not isinstance(parsed_t, list) or any(
                        not isinstance(item, dict) or "title" not in item or "url" not in item or "snippet" not in item
                        for item in parsed_t
                    ):
                        raise R12ValidationError(f"Case {cid}: web.search tool result must be list of {{title,url,snippet}}")

            if task == "discovery.search":
                prob = c.get("problem")
                scorer_rec = lib_store["scorer_by_cid"].get(cid) or {}
                best_known = (prob.get("best_known") if isinstance(prob, dict) else None)
                if best_known is None:
                    best_known = scorer_rec.get("best_known")
                src_best = (prob.get("source_of_best_known") if isinstance(prob, dict) else None)
                if not isinstance(src_best, str):
                    src_best = scorer_rec.get("source_of_best_known")
                if not isinstance(prob, dict) or not isinstance(prob.get("statement"), str) or not prob["statement"].strip():
                    raise R12ValidationError(f"Case {cid}: discovery.search requires problem.statement")
                if prob.get("score_direction") not in ("min", "max") or best_known is None or not isinstance(src_best, str):
                    raise R12ValidationError(f"Case {cid}: discovery.search problem missing score_direction/best_known/source_of_best_known")
                checker_path = str(c.get("checker") or "").strip()
                if not checker_path.startswith(f"programs/{cid}/") or checker_path not in members:
                    raise R12ValidationError(f"Case {cid}: discovery.search checker missing under programs/{cid}/")
                attempts = c.get("attempts")
                if not isinstance(attempts, list) or not attempts:
                    raise R12ValidationError(f"Case {cid}: discovery.search requires non-empty attempts array")
                for ai, att in enumerate(attempts):
                    is_inv_att = isinstance(att, dict) and (att.get("invalid") is True or att.get("feasible") is False or att.get("verdict") in ("invalid", "infeasible"))
                    if (
                        not isinstance(att, dict)
                        or ("score" not in att and not is_inv_att)
                        or not isinstance(att.get("verdict"), str)
                        or (not isinstance(att.get("program"), str) and not isinstance(att.get("proposal"), str))
                    ):
                        raise R12ValidationError(f"Case {cid}: discovery.search attempts[{ai}] must have {{program, score, verdict}}")
                    if isinstance(att.get("program"), str) and att["program"].startswith("programs/") and att["program"] not in members:
                        raise R12ValidationError(f"Case {cid}: discovery.search attempts[{ai}] missing file {att['program']}")
            try:
                r12_library.validate_case_astra_and_library(cid, task, c, members, exhibit_texts, lib_store)
            except ValueError as ast_exc:
                raise R12ValidationError(str(ast_exc)) from ast_exc

            if c.get("answer") is None:
                raise R12ValidationError(f"Case {cid}: missing answer")

            chk = c.get("check")
            if not isinstance(chk, dict):
                raise R12ValidationError(f"Case {cid}: missing check object")
            chk_type = str(chk.get("type") or "").strip()
            if chk_type not in VALID_CHECK_TYPES:
                raise R12ValidationError(f"Case {cid}: invalid check.type '{chk_type}'")

            if isinstance(c["answer"], str) and task != "output.structured" and chk_type != "json_schema":
                prose_segments.append(c["answer"])
            quotes = _quoted_with_digits(c, exhibit_texts)
            _check_consistent_digits([quotes.sub(" ", s) if quotes else s for s in prose_segments], language, cid)

            if chk_type == "program_tests":
                if run_programs:
                    run_chk = {**chk, "_witness": c["witness"]} if c.get("witness") is not None else chk
                    _run_case_programs(cid, members, c["answer"], run_chk, timeout_sec=program_timeout_sec, task=task)
                elif not any(k.startswith(f"programs/{cid}/") for k in members):
                    raise R12ValidationError(f"Case {cid}: check.type='program_tests' missing files under programs/{cid}/")
                program_test_cases += 1
            elif task == "discovery.search" and c.get("witness") is not None and run_programs:
                _run_case_programs(
                    cid,
                    members,
                    c["answer"],
                    {**chk, "_witness": c["witness"]},
                    timeout_sec=program_timeout_sec,
                    task=task,
                )
            elif chk_type == "json_schema":
                ans_val = c["answer"]
                if isinstance(ans_val, str):
                    try:
                        ans_val = json.loads(ans_val)
                    except json.JSONDecodeError as exc:
                        raise R12ValidationError(f"Case {cid}: json_schema answer invalid JSON ({exc})") from exc
                if isinstance(chk.get("schema"), dict):
                    err = _validate_simple_json_schema(ans_val, chk["schema"])
                    if err:
                        raise R12ValidationError(f"Case {cid}: answer failed check.schema ({err})")
            elif chk_type == "number":
                candidates = _extract_numeric_candidates(c["answer"])
                if not candidates:
                    raise R12ValidationError(f"Case {cid}: check.type='number' requires numeric answer")
                raw_exp = chk.get("value") if "value" in chk else chk.get("expected")
                exp_cands = _extract_numeric_candidates(raw_exp) if raw_exp is not None else []
                if exp_cands:
                    exp_num = exp_cands[0]
                    base_tol = float(chk.get("tolerance", 1e-6))
                    tol = min(base_tol, max(1e-6, abs(exp_num) * 1e-6)) if task == "discovery.search" else base_tol
                    if not any(abs(cand - exp_num) <= tol for cand in candidates):
                        raise R12ValidationError(f"Case {cid}: numeric answer {candidates[0]} != expected {exp_num}")
            elif chk_type == "exact":
                exp_val = chk.get("expected") if "expected" in chk else chk.get("value")
                if exp_val is not None and not _same_exact_answer(c["answer"], exp_val):
                    raise R12ValidationError(
                        f"Case {cid}: exact answer mismatch: answer {_short_json(c['answer'])} "
                        f"is not check.expected {_short_json(exp_val)}"
                    )

            if task == "documents.create":
                slides_arr = c.get("slides") if isinstance(c.get("slides"), list) else []
                slides_text = "\n".join(
                    f"Slide {si + 1}: {sl.get('title', '')}\n{sl.get('title', '')}\n"
                    + "\n".join(str(b) for b in (sl.get("bullets") or []))
                    for si, sl in enumerate(slides_arr)
                    if isinstance(sl, dict)
                )
                all_asst = "\n".join(
                    m["content"] for m in (c.get("messages") or []) if m.get("role") == "assistant" and isinstance(m.get("content"), str)
                ) or last_assistant_text
                haystack = f"{c['answer']}\n{all_asst}\n{slides_text}\n" + "\n".join(exhibit_texts.values())
                _norm_doc = lambda s: re.sub(r"\s+", " ", re.sub(r"[\u2013\u2014:-]+", " ", re.sub(r"[*_`#]+", "", s))).lower()
                norm_haystack = _norm_doc(haystack)
                for key in ("required_elements", "contains", "headings", "values", "cells"):
                    req_items = chk.get(key)
                    if isinstance(req_items, list):
                        for req_item in req_items:
                            if not isinstance(req_item, str):
                                continue
                            stripped = re.sub(
                                r"^(?:Slide|Step|স্লাইড|ধাপ)\s*[-#:]?\s*[\d০-৯]+\s*[:—–.-]\s*",
                                "",
                                req_item,
                                flags=re.IGNORECASE,
                            ).strip()
                            found = (
                                req_item in haystack
                                or _norm_doc(req_item) in norm_haystack
                                or (len(stripped) >= 6 and _norm_doc(stripped) in norm_haystack)
                            )
                            if not found:
                                raise R12ValidationError(f"Case {cid}: documents.create missing required element '{req_item}'")

            rub_err, has_rubric = r12_rubric.validate_case_rubric_items(
                cid,
                c,
                chk,
                f"{c['answer']}\n{last_assistant_text}",
                "\n".join(exhibit_texts.values()) if task == "documents.create" else "",
            )
            if rub_err:
                raise R12ValidationError(rub_err)
            if has_rubric:
                rubric_cases += 1

            citations = c.get("citations")
            if not isinstance(citations, list):
                raise R12ValidationError(f"Case {cid}: citations must be a list")
            if task in CITATION_REQUIRED_TASKS and not citations:
                raise R12ValidationError(f"Case {cid}: task '{task}' requires at least one verbatim citation")
            deliverable_ex_ids = {
                str(ex.get("exhibit_id") or "").strip()
                for ex in exhibits
                if isinstance(ex, dict)
                and (
                    ex.get("role") == "deliverable"
                    or ex.get("source_role") == "deliverable"
                    or ex.get("kind") == "deliverable"
                    or ex.get("is_deliverable") is True
                )
            }
            self_cite_err = r12_self_citation.find_self_citation_error(cid, c, deliverable_ex_ids)
            if self_cite_err:
                raise R12ValidationError(self_cite_err)
            cited_ex_ids: set[str] = set()
            for ci, cit in enumerate(citations):
                if not isinstance(cit, dict):
                    raise R12ValidationError(f"Case {cid}: invalid citation {ci}")
                ex_id = str(cit.get("exhibit_id") or "").strip()
                quote = cit.get("quote")
                claim = str(cit.get("claim") or "").strip()
                if not claim or not isinstance(quote, str) or not quote:
                    raise R12ValidationError(f"Case {cid}: citation {ci} missing claim or quote")
                if task == "documents.create" and ex_id in deliverable_ex_ids:
                    raise R12ValidationError(
                        f"Case {cid}: documents.create citation {ci} must cite a source exhibit, not deliverable '{ex_id}'"
                    )
                if ex_id not in exhibit_texts:
                    raise R12ValidationError(f"Case {cid}: citation {ci} unknown exhibit_id '{ex_id}'")
                if quote not in exhibit_texts[ex_id]:
                    raise R12ValidationError(f"Case {cid}: citation {ci} quote not found verbatim in '{ex_id}'")
                cited_ex_ids.add(ex_id)

            # Inline [exhibit_id] citations in final assistant turn must match exhibits + citations
            inline_ids = EX_BRACKET_RE.findall(FENCE_CODE_RE.sub(" ", last_assistant_text))
            for tok in inline_ids:
                if tok in exhibit_texts:
                    if tok not in cited_ex_ids:
                        raise R12ValidationError(f"Case {cid}: inline bracket [{tok}] must also appear in citations")
                elif exhibits and KNOWN_EX_PREFIX_RE.fullmatch(tok):
                    raise R12ValidationError(f"Case {cid}: inline bracket [{tok}] references unknown exhibit_id")

            if chk_type == "citations":
                req_cits = chk.get("required")
                if isinstance(req_cits, list):
                    for req_id in req_cits:
                        if not isinstance(req_id, str) or req_id not in cited_ex_ids:
                            raise R12ValidationError(f"Case {cid}: check.required exhibit '{req_id}' missing from citations")
                        if f"[{req_id}]" not in last_assistant_text and f"[{req_id}]" not in str(c["answer"]):
                            raise R12ValidationError(f"Case {cid}: check.required exhibit '[{req_id}]' missing in assistant answer")
                req_contains = chk.get("contains")
                if isinstance(req_contains, list):
                    combined = f"{c['answer']}\n{last_assistant_text}"
                    for needle in req_contains:
                        if isinstance(needle, str) and needle not in combined:
                            raise R12ValidationError(f"Case {cid}: answer missing check.contains substring '{needle}'")

            noise = c.get("noise")
            if noise is not None:
                if not isinstance(noise, list):
                    raise R12ValidationError(f"Case {cid}: noise must be a list")
                if noise:
                    noise_cases += 1
                    has_rel = False
                    for ni, n_item in enumerate(noise):
                        if not isinstance(n_item, dict) or not isinstance(n_item.get("relevant"), bool):
                            raise R12ValidationError(f"Case {cid}: noise[{ni}] missing boolean relevant")
                        n_ex = str(n_item.get("exhibit_id") or "").strip()
                        n_quote = n_item.get("quote")
                        if n_ex not in exhibit_texts or not isinstance(n_quote, str) or not n_quote or n_quote not in exhibit_texts[n_ex]:
                            raise R12ValidationError(f"Case {cid}: noise[{ni}] quote not found in '{n_ex}'")
                        if n_item["relevant"]:
                            has_rel = True
                    if has_rel:
                        noise_late_correction += 1

            if require_course_correction:
                try:
                    g_res = r12_grounding.validate_case_grounding_and_offsets(cid, c, exhibit_texts)
                    note_err = validate_note_fields(cid, c, exhibit_texts)
                    if note_err:
                        raise ValueError(note_err)
                    quote_err = validate_quote_sources(cid, c)
                    if quote_err:
                        raise ValueError(quote_err)
                    sealed_err = validate_sealed_case(cid, c)
                    if sealed_err:
                        raise ValueError(sealed_err)
                    own_err = validate_own_check(cid, c)
                    if own_err:
                        raise ValueError(own_err)
                    hygiene_err = validate_text_hygiene(cid, c, exhibit_texts)
                    if hygiene_err:
                        raise ValueError(hygiene_err)
                    intake_err = validate_intake_case(cid, c, exhibit_texts, intake_declared)
                    if intake_err:
                        raise ValueError(intake_err)
                    m_res = r12_grounding.validate_case_course_metadata(
                        cid, c, last_assistant_text, exhibit_texts, allow_unreviewed_legacy=training_mode
                    )
                    prog_prefix = f"programs/{cid}/"
                    case_prog_files = {k[len(prog_prefix):]: v for k, v in members.items() if k.startswith(prog_prefix)}
                    r_res = r12_grounding.validate_case_receipts_doc_read_and_numbers(
                        cid,
                        task,
                        messages,
                        exhibit_texts,
                        c["answer"],
                        last_assistant_text,
                        execute_python=run_programs,
                        prog_files=case_prog_files or None,
                    )
                    r12_semantics.validate_dependent_tool_chain(cid, task, messages)
                    r12_semantics.validate_approach_and_presentation(cid, c, last_assistant_text, exhibit_texts)
                    semantic_signals.append(
                        r12_semantics.inspect_case_semantic_signals(c, exhibit_texts, last_assistant_text)
                    )
                except ValueError as g_exc:
                    raise R12ValidationError(str(g_exc)) from g_exc
                if g_res["has_grounding"]:
                    grounding_cases += 1
                receipt_verified_cases += 1
                if m_res["skill"] == "presentation":
                    presentation_cases += 1
                elif m_res["skill"] == "explanation":
                    explanation_cases += 1
                unique_families.add(m_res["family_id"])
                case_meta_list.append(m_res)
                assistant_chars += r_res["assistant_chars"]
                tool_chars += r_res["tool_chars"]

            exhibit_hashes.sort()
            vis = [
                [m.get("role"), m.get("content", ""), m.get("tool_calls"), m["reasoning_content"]]
                if isinstance(m.get("reasoning_content"), str) and m.get("reasoning_content")
                else [m.get("role"), m.get("content", ""), m.get("tool_calls")]
                for m in messages
            ]
            case_hashes.append(_sha256_hex(json.dumps([task, vis, exhibit_hashes, c["answer"]], sort_keys=False, ensure_ascii=False)))

        if require_tool_reasoning and not training_mode:
            batch_r_err = r12_reasoning.validate_batch_tool_reasoning(total_tool_turns, reasoned_tool_turns)
            if batch_r_err:
                raise R12ValidationError(batch_r_err)
        open_seed_err = r12_anti_repetition.check_anti_repetition_open_seeds(open_web_urls)
        if open_seed_err:
            raise R12ValidationError(open_seed_err)
        if require_course_correction and training_mode:
            try:
                r12_grounding.validate_batch_integrity(parsed_cases, case_meta_list)
            except ValueError as bi_exc:
                raise R12ValidationError(str(bi_exc)) from bi_exc
        elif require_course_correction:
            try:
                r12_grounding.validate_batch_course_mix(
                    parsed_cases,
                    case_meta_list,
                    {
                        "noise_cases": noise_cases,
                        "multi_exhibit_cases": multi_exhibit_2plus_cases,
                        "assistant_chars": assistant_chars,
                        "tool_chars": tool_chars,
                        "target_mix_tag": m_mix,
                        "declared_tools": declared_tools,
                        "intake_contract": intake_declared,
                    },
                )
                r12_semantics.validate_batch_semantic_quality(parsed_cases, case_meta_list, semantic_signals, m_mix)
            except ValueError as bm_exc:
                raise R12ValidationError(str(bm_exc)) from bm_exc

        return {
            "ok": True,
            "batch_id": batch_id,
            "defects": [],
            "case_hashes": case_hashes,
            "summary": {
                "format_version": R12_FORMAT_VERSION,
                "case_count": len(parsed_cases),
                "tasks": tasks,
                "languages": languages,
                "difficulties": difficulties,
                "multiturn_10plus": multiturn_10plus,
                "tools_chain_count": tools_chain_count,
                "tools_with_recovery": tools_with_recovery,
                "noise_cases": noise_cases,
                "noise_late_correction": noise_late_correction,
                "program_test_cases": program_test_cases,
                "long_doc_cases": long_doc_cases,
                "repo_agent_cases": repo_agent_cases,
                "repo_grounded_cases": repo_grounded_cases,
                "frontier_32k_cases": frontier_32k_cases,
                "multi_exhibit_cases": multi_exhibit_cases,
                "multi_exhibit_2plus_cases": multi_exhibit_2plus_cases,
                "grounding_cases": grounding_cases,
                "receipt_verified_cases": receipt_verified_cases,
                "presentation_cases": presentation_cases,
                "explanation_cases": explanation_cases,
                "assistant_chars": assistant_chars,
                "tool_chars": tool_chars,
                "family_count": len(unique_families),
                "max_exhibit_chars": max_exhibit_chars,
                "multi_file_repo_cases": multi_file_repo_cases,
                "max_repo_files": max_repo_files,
                "open_license_cases": open_license_cases,
                "unique_system_prompts": len(unique_system_prompts),
                "rubric_cases": rubric_cases,
                "total_tool_turns": total_tool_turns,
                "reasoned_tool_turns": reasoned_tool_turns,
                "tool_reasoning_cases": tool_reasoning_cases,
            },
        }
    except R12ValidationError as exc:
        return {"ok": False, "batch_id": None, "defects": [str(exc)], "case_hashes": [], "summary": None}


def validate_r12_path(
    target: str | Path,
    *,
    max_bytes: int = MAX_R12_ZIP_BYTES,
    run_programs: bool = True,
    require_tool_reasoning: bool = True,
    require_repo_grounding: bool = True,
    require_course_correction: bool = True,
) -> dict:
    p = Path(target)
    if p.is_file():
        res = validate_r12_zip_bytes(
            p.read_bytes(),
            max_bytes=max_bytes,
            run_programs=run_programs,
            require_tool_reasoning=require_tool_reasoning,
            require_repo_grounding=require_repo_grounding,
            require_course_correction=require_course_correction,
        )
        return {"ok": res["ok"], "files": [{**res, "file": p.name}], "mix": _aggregate_mix([res] if res["ok"] else [])}

    if not p.is_dir():
        return {"ok": False, "files": [], "defects": [f"Path not found: {target}"], "mix": _aggregate_mix([])}

    zips = sorted(p.glob("*.zip"))
    results = []
    seen_case_hashes: dict[str, str] = {}
    all_ok = bool(zips)
    for zp in zips:
        res = validate_r12_zip_bytes(
            zp.read_bytes(),
            max_bytes=max_bytes,
            run_programs=run_programs,
            require_tool_reasoning=require_tool_reasoning,
            require_repo_grounding=require_repo_grounding,
            require_course_correction=require_course_correction,
        )
        if res["ok"]:
            for ch in res["case_hashes"]:
                if ch in seen_case_hashes:
                    res["ok"] = False
                    res["defects"] = [f"Duplicate case content already seen in {seen_case_hashes[ch]}"]
                    break
                seen_case_hashes[ch] = zp.name
        if not res["ok"]:
            all_ok = False
        results.append({"file": zp.name, "ok": res["ok"], "batch_id": res["batch_id"], "defects": res["defects"], "summary": res["summary"]})

    return {
        "ok": all_ok,
        "zip_count": len(zips),
        "passed_count": sum(1 for r in results if r["ok"]),
        "failed_count": sum(1 for r in results if not r["ok"]),
        "mix": _aggregate_mix([r for r in results if r["ok"]]),
        "files": results,
    }


def _aggregate_mix(passing: list[dict]) -> dict:
    total_cases = 0
    tasks: dict[str, int] = {}
    languages: dict[str, int] = {}
    multiturn_10plus = 0
    tools_chain = 0
    tools_recovery = 0
    noise_cases = 0
    noise_late = 0
    long_doc_cases = 0
    repo_agent_cases = 0
    total_tool_turns = 0
    reasoned_tool_turns = 0
    for r in passing:
        s = r.get("summary") or {}
        total_cases += int(s.get("case_count", 0))
        for k, v in (s.get("tasks") or {}).items():
            tasks[k] = tasks.get(k, 0) + int(v)
        for k, v in (s.get("languages") or {}).items():
            languages[k] = languages.get(k, 0) + int(v)
        multiturn_10plus += int(s.get("multiturn_10plus", 0))
        tools_chain += int(s.get("tools_chain_count", 0))
        tools_recovery += int(s.get("tools_with_recovery", 0))
        noise_cases += int(s.get("noise_cases", 0))
        noise_late += int(s.get("noise_late_correction", 0))
        long_doc_cases += int(s.get("long_doc_cases", 0))
        repo_agent_cases += int(s.get("repo_agent_cases", 0))
        total_tool_turns += int(s.get("total_tool_turns", 0))
        reasoned_tool_turns += int(s.get("reasoned_tool_turns", 0))

    pct = lambda n: round((n / total_cases) * 100, 1) if total_cases else 0.0
    bn_cases = languages.get("bn", 0) + languages.get("mixed", 0)
    return {
        "total_cases": total_cases,
        "tasks": tasks,
        "languages": languages,
        "mix_percentages": {
            "multiturn_pct": pct(tasks.get("conversation.multiturn", 0)),
            "tools_chain_pct": pct(tasks.get("tools.chain", 0)),
            "research_pct": pct(tasks.get("research.web", 0) + tasks.get("discovery.search", 0)),
            "propose_check_improve_pct": pct(tasks.get("code.write", 0) + tasks.get("code.debug", 0) + tasks.get("reasoning.math", 0)),
            "documents_pct": pct(tasks.get("documents.read", 0) + tasks.get("documents.create", 0)),
            "structured_pct": pct(tasks.get("output.structured", 0)),
            "bangla_or_mixed_pct": pct(bn_cases),
        },
        "multiturn_10plus": multiturn_10plus,
        "tools_chain_count": tools_chain,
        "tools_with_recovery": tools_recovery,
        "noise_cases": noise_cases,
        "noise_late_correction": noise_late,
        "long_doc_cases": long_doc_cases,
        "repo_agent_cases": repo_agent_cases,
        "total_tool_turns": total_tool_turns,
        "reasoned_tool_turns": reasoned_tool_turns,
        "tool_reasoning_pct": round((reasoned_tool_turns / total_tool_turns) * 100, 1) if total_tool_turns else 0.0,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate r12.1-zip/1 corpus ZIPs and run Python program_tests.")
    parser.add_argument("target", help="Path to a single .zip or directory of .zip batches")
    parser.add_argument("--no-run-programs", action="store_true", help="Skip executing programs/<case_id>/ Python tests")
    parser.add_argument("--json", action="store_true", help="Print JSON output")
    args = parser.parse_args(argv)

    report = validate_r12_path(args.target, run_programs=not args.no_run_programs)
    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        status = "PASS" if report.get("ok") else "FAIL"
        print(f"[{status}] checked={len(report.get('files', []))} mix={json.dumps(report.get('mix', {}), ensure_ascii=False)}")
        for f in report.get("files", []):
            if not f.get("ok"):
                print(f"  - {f.get('file')}: {'; '.join(f.get('defects', []))}")
    return 0 if report.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
