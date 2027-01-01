"""Attribution sanitizer for r12.1-zip/1 corpus archives."""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import re
import unicodedata
import zipfile

from r12_review_record import repair_review_record

CRAFTLY_ATTRIBUTION_REPLACEMENT = "Developed by Craftly's Development Team"
CRAFTLY_TEAM_NAME = "Craftly's Development Team"

_URL_SPAN_RE = re.compile(r"https?://[^\s\"'<>()]+", re.IGNORECASE)

_TEXT_EXTS = {
    ".txt", ".md", ".csv", ".tsv", ".json", ".jsonl", ".html", ".htm",
    ".xml", ".yaml", ".yml", ".log", ".py", ".js", ".ts", ".jsx", ".tsx",
    ".sql", ".sh", ".css", ".ini", ".cfg", ".toml",
}

# The rules and their order are those of src/features/r12/r12.attribution.ts (ADR 0057); both
# run static-suite/fixtures/attribution_cases.json.
_MODEL = (
    r"(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[\s-]+)?"
    r"(?:(?:gemini|gmni)(?:[\s-]+(?:pro|flash|ultra|neon|nano|[0-9][\w.]*)){0,3}"
    r"|claude(?:[\s-]+(?:opus|sonnet|haiku|code|instant|[0-9][\w.]*)){0,4}"
    r"|(?:opus|sonnet|haiku)(?:[\s-]+[0-9][\w.]*)?"
    r"|chat\s*gpt(?:[\s-]*[0-9][\w.]*)?|gpt-[\w.-]+|openai|anthropic|astra(?:[\s-]+(?:ai|model|[0-9][\w.]*))?"
    r"|grok(?:[\s-]*[0-9][\w.]*)?|llama(?:[\s-]*[0-9][\w.]*)?|deepseek(?:[\s-]*[vr][0-9][\w.]*)?"
    r"|qwen(?:[\s-]*[0-9][\w.]*)?|perplexity(?:\s+ai)?|(?:an?\s+)?ai\s+(?:assistant|language\s+model))"
)
_PHRASE_RE = re.compile(
    r"\b(?:written|developed|generated|created|authored|built|produced|prepared|crafted|reviewed|compiled|edited|powered)"
    rf"\s+(?:by|with|using)\s+(?:the\s+)?{_MODEL}\b",
    re.IGNORECASE | re.ASCII,
)
_META_LINE_RE = re.compile(
    r"(^[ \t]*(?:#|//|\*|[-•]|<!--)?[ \t]*(?:author|authors|by|written[_\s-]?by|generated[_\s-]?by|developed[_\s-]?by"
    rf"|attribution|model|ai_model|generator|tool)[ \t]*[:=][ \t]*)({_MODEL})\b([^\n]*)",
    re.IGNORECASE | re.ASCII | re.MULTILINE,
)
_SELF_REF_RE = re.compile(
    r"\b(?:as\s+an\s+ai\s+language\s+model|as\s+an\s+ai\s+model(?=,?\s+(?:i|we)\b)|i\s+am\s+(?:gemini|gmni|claude|chat\s*gpt|astra|opus|sonnet"
    r"|an\s+ai(?:\s+language)?\s+model))\b[^.\n।!?]*[.।]?",
    re.IGNORECASE | re.ASCII,
)
_BANGLA_PHRASE_RE = re.compile(
    r"(?:লিখেছে|লিখেছেন|তৈরি করেছে|জেনারেট করেছে|প্রস্তুত করেছে|বিকশিত করেছে)\s*(?:জেমিনি|ক্লড|চ্যাট\s*জিপিটি|অ্যাস্ট্রা|ওপাস|ওপেন\s*এআই|অ্যানথ্রপিক"
    r"|Gemini|GMNI|Claude|Opus|Sonnet|Astra|Chat\s*GPT|GPT-[\w.-]+)(?=\s*(?:\Z|[।.!?\n\"',;)]))",
    re.IGNORECASE | re.ASCII,
)
_STANDALONE_RE = re.compile(
    r"\b(?:google\s+(?:gemini|gmni)(?:[\s-]+(?:pro|flash|ultra|nano|[0-9][0-9.]*)){0,3}"
    r"|gmni(?:[\s-]+(?:pro|flash|ultra|neon|nano|[0-9][0-9.]*)){0,3}"
    r"|gemini[\s-]+(?:pro|flash|ultra|nano|[0-9]\.[0-9])(?:[\s-]+(?:pro|flash|ultra|nano)){0,2}"
    r"|anthropic\s+claude(?:[\s-]+(?:opus|sonnet|haiku|[0-9][0-9.]*)){0,3}"
    r"|claude[\s-]+(?:opus|sonnet|haiku|code|instant|[0-9]\.[0-9])(?:[\s-]+(?:opus|sonnet|haiku|[0-9][0-9.]*)){0,3}"
    r"|(?:opus|sonnet|haiku)[\s-]+[0-9]\.[0-9]"
    r"|chat\s*gpt(?:[\s-]*[0-9][\w.]*)?|gpt-(?:[0-9][\w.-]*|o[134][\w.-]*)|openai|astra\s+(?:ai|model)"
    r"|grok[\s-]*[0-9][\w.-]*|deepseek[-\s]*[vr][0-9][\w.-]*|llama[-\s]*[234][\w.-]*|qwen[-\s]*[0-9][\w.-]*|perplexity\s+ai"
    r")\b|জেমিনি\s+(?:প্রো|ফ্ল্যাশ|নিওন|[0-9০-৯]\.[0-9০-৯])|ক্লড\s+(?:ওপাস|সনেট|হাইকু|[0-9০-৯]\.[0-9০-৯])|চ্যাট\s*জিপিটি|ওপেন\s*এআই",
    re.IGNORECASE | re.ASCII,
)
_NAMED_IN_SOURCES_RE = re.compile(
    r"\b(?:gemini|claude|anthropic|openai|chat\s*gpt|gpt|astra|grok|deepseek|llama|qwen|perplexity|opus|sonnet|haiku)\b"
    r"|জেমিনি|ক্লড|জিপিটি|এআই|ওপাস|অ্যানথ্রপিক",
    re.IGNORECASE | re.ASCII,
)
_AUTHOR_ONLY_RE = re.compile(
    r"^\s*(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[-\s]+)?(?:(?:gemini|gmni)(?:[-\s]+(?:pro|flash|ultra|neon|nano|[0-9][\w.-]*)){0,4}"
    r"|claude(?:[-\s]+(?:opus|sonnet|haiku|code|instant|ai|[0-9][\w.-]*)){0,5}|(?:opus|sonnet|haiku)(?:[-\s]+[0-9][\w.-]*)?|chat\s*gpt[\s\w.-]*"
    r"|gpt-[\w.-]+|openai|anthropic|astra|grok[\s0-9.-]*|deepseek[\w.-]*|llama[\w.-]*|qwen[\w.-]*|mistral[\w.-]*|perplexity|জেমিনি.*"
    r"|ক্লড(?:\s+(?:ওপাস|সনেট|হাইকু).*)?|চ্যাট\s*জিপিটি.*|ওপাস|অ্যাস্ট্রা)\s*$",
    re.IGNORECASE | re.ASCII,
)
_BARE_NAME_RE = re.compile(r"(?:claude|gemini|astra|opus|sonnet|haiku|grok|llama|perplexity)$", re.IGNORECASE | re.ASCII)
_SURNAME_RE = re.compile(r"[\s-]+[A-Z][a-z]", re.ASCII)
# Evidence, calls and results: what was read, searched or run, kept as it happened.
_EVIDENCE_KEYS = {"exhibits", "passages", "citations", "noise", "answer_span", "library_refs", "tool_calls", "execution_receipt"}

_PROTECTED_MANIFEST_KEYS = {
    "format_version",
    "batch_id",
    "created",
    "case_count",
    "sha256",
    "file_sha256",
    "custom_tools",
    "declared_tools",
    "tools",
    "checker",
}


def _is_person(match: str, after: str) -> bool:
    """"created by Claude Monet": the name goes on, so this is a person, not a model."""
    return bool(_BARE_NAME_RE.search(match) and _SURNAME_RE.match(after))


def _scrub_segment(segment: str, sources: str, mode: str) -> str:
    def unless_quoted(replacement: str):
        return lambda m: m.group(0) if sources and m.group(0).strip() in sources else replacement

    def phrase(m: re.Match[str]) -> str:
        return m.group(0) if _is_person(m.group(0), m.string[m.end():]) else unless_quoted(CRAFTLY_ATTRIBUTION_REPLACEMENT)(m)

    def meta_line(m: re.Match[str]) -> str:
        return m.group(0) if _is_person(m.group(2), m.group(3)) else unless_quoted(m.group(1) + CRAFTLY_ATTRIBUTION_REPLACEMENT)(m)

    out = _SELF_REF_RE.sub(unless_quoted(f"{CRAFTLY_ATTRIBUTION_REPLACEMENT}."), segment)
    if mode == "self":
        return out
    out = _META_LINE_RE.sub(meta_line, _PHRASE_RE.sub(phrase, out))
    out = _BANGLA_PHRASE_RE.sub(unless_quoted(CRAFTLY_ATTRIBUTION_REPLACEMENT), out)
    return _STANDALONE_RE.sub(CRAFTLY_TEAM_NAME, out) if mode == "all" else out


def sanitize_attribution_text(text: str, mode: str = "all", sources: str = "") -> tuple[str, bool]:
    """Remove AI credits and self-references the author wrote. mode: all | credits (no lone names) | self."""
    parts: list[str] = []
    last = 0
    for m in _URL_SPAN_RE.finditer(text):
        parts += [_scrub_segment(text[last:m.start()], sources, mode), m.group(0)]
        last = m.end()
    parts.append(_scrub_segment(text[last:], sources, mode))
    out = "".join(parts)
    return (text, False) if out == text else (unicodedata.normalize("NFC", out), True)


# The team's credit is not a tool; which tool it was is not known here (r12.attribution.ts).
UNRECORDED_TOOL = "unrecorded-tool"
_TEAM_AS_TOOL_RE = re.compile(r"^\s*(?:developed\s+by\s+craftly|craftly['\u2019]?s?\s+development\s+team)", re.IGNORECASE)


def _normalize_tool_label(raw_name: str) -> str:
    if _TEAM_AS_TOOL_RE.match(raw_name):
        return UNRECORDED_TOOL
    return re.sub(
        r"^\s*(?:written|developed|generated|created|authored|drafted|edited|reviewed)\s+by\s+",
        "",
        raw_name,
        flags=re.IGNORECASE,
    ).strip()


def _sanitize_tools_used_list(raw_tools: list[object]) -> tuple[list[object], bool]:
    changed = False
    new_tools: list[object] = []
    seen_tools: set[str] = set()
    for entry in raw_tools:
        if isinstance(entry, str):
            next_name = _normalize_tool_label(entry) or entry
            if next_name != entry:
                changed = True
            if next_name not in seen_tools:
                seen_tools.add(next_name)
                new_tools.append(next_name)
            else:
                changed = True
            continue
        if isinstance(entry, dict):
            obj = dict(entry)
            if isinstance(obj.get("name"), str):
                next_name = _normalize_tool_label(obj["name"]) or obj["name"]
                if next_name != obj["name"]:
                    obj["name"] = next_name
                    changed = True
                    if next_name == UNRECORDED_TOOL and not str(obj.get("purpose") or "").strip():
                        obj["purpose"] = "drafting"
            sig = json.dumps(obj, sort_keys=True, ensure_ascii=False)
            if sig not in seen_tools:
                seen_tools.add(sig)
                new_tools.append(obj)
            else:
                changed = True
            continue
        new_tools.append(entry)
    return (new_tools if changed else raw_tools), changed


def _sanitize_authors(raw: list[object]) -> tuple[list[object], bool]:
    out: list[object] = []
    for a in raw:
        if isinstance(a, str):
            a = CRAFTLY_ATTRIBUTION_REPLACEMENT if _AUTHOR_ONLY_RE.match(a) else sanitize_attribution_text(a)[0]
            if a in out:
                continue
        out.append(a)
    return (out, True) if out != raw else (raw, False)


def _sanitize_json_value(value: object, mode: str = "all", sources: str = "") -> tuple[object, bool]:
    if isinstance(value, str):
        return sanitize_attribution_text(value, mode, sources)
    if isinstance(value, list):
        pairs = [_sanitize_json_value(item, mode, sources) for item in value]
        changed = any(ch for _, ch in pairs)
        return ([v for v, _ in pairs] if changed else value), changed
    if not isinstance(value, dict) or value.get("role") in ("tool", "user"):
        return value, False
    changed = False
    out: dict[str, object] = {}
    for k, v in value.items():
        if k in _EVIDENCE_KEYS:
            out[k] = v
            continue
        if k == "tools_used" and isinstance(v, list):
            out[k], ch = _sanitize_tools_used_list(v)
        elif k == "authors" and isinstance(v, list):
            out[k], ch = _sanitize_authors(v)
        else:
            out[k], ch = _sanitize_json_value(v, mode, sources)
        changed = changed or ch
    return (out if changed else value), changed


def _case_sources(case: dict, members: dict[str, bytes]) -> str:
    """The words a case was given: its exhibits, tool results and user messages."""
    given: list[str] = []
    for ex in case.get("exhibits") or []:
        for key in ("path", "text_path"):
            data = members.get(str(ex.get(key) or "")) if isinstance(ex, dict) else None
            if data is not None:
                given.append(data.decode("utf-8", errors="ignore"))
    for m in case.get("messages") or []:
        if isinstance(m, dict) and m.get("role") in ("user", "tool") and isinstance(m.get("content"), str):
            given.append(m["content"])
    return "\n".join(given)


def _sanitize_jsonl_text(raw_text: str, members: dict[str, bytes], repair_review: bool = False) -> tuple[str, bool]:
    changed = False
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    out_lines: list[str] = []
    for line in raw_text.split("\n"):
        if not line.strip():
            out_lines.append(line)
            continue
        try:
            obj = json.loads(line)
            if not isinstance(obj, dict):
                raise ValueError("a case is an object")
            sources = _case_sources(obj, members)
            nv, ch = _sanitize_json_value(obj, "self" if _NAMED_IN_SOURCES_RE.search(sources) else "all", sources)
            if repair_review and isinstance(nv, dict) and repair_review_record(nv, today):
                ch = True
            if ch:
                changed = True
                out_lines.append(json.dumps(nv, ensure_ascii=False))
            else:
                out_lines.append(line)
        except Exception:
            out_lines.append(line)  # not a case: the validator refuses it as it is
    return (unicodedata.normalize("NFC", "\n".join(out_lines)) if changed else raw_text), changed


def _is_text_entry(path: str) -> bool:
    dot = path.rfind(".")
    return dot >= 0 and path[dot:].lower() in _TEXT_EXTS


def prepare_r12_upload_bytes(raw_bytes: bytes) -> bytes | None:
    """What the CLI sends: the cleaned archive, with the review record repaired as the website and the server do."""
    return sanitize_r12_attribution_bytes(raw_bytes, repair_review=True)


def sanitize_r12_attribution_bytes(raw_bytes: bytes, repair_review: bool = False) -> bytes | None:
    """Take AI credits out of the manifest, cases.jsonl and programs (never out of pages); recompute SHA-256."""
    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
            members = {info.filename: zf.read(info.filename) for info in zf.infolist() if not info.is_dir()}
    except Exception:
        return None
    if "manifest.json" not in members or "cases.jsonl" not in members:
        return None
    try:
        manifest = json.loads(members["manifest.json"].decode("utf-8"))
    except Exception:
        return None
    if not isinstance(manifest, dict) or manifest.get("format_version") != "r12.1-zip/1":
        return None
    hash_field = "sha256" if isinstance(manifest.get("sha256"), dict) else ("file_sha256" if isinstance(manifest.get("file_sha256"), dict) else None)
    if not hash_field:
        return None
    hash_map = dict(manifest[hash_field])
    for path, data in members.items():
        if path == "manifest.json":
            continue
        exp = str(hash_map.get(path) or "").lower()
        if len(exp) != 64 or hashlib.sha256(data).hexdigest() != exp:
            return None

    changed = False
    open_part = {k: v for k, v in manifest.items() if k not in _PROTECTED_MANIFEST_KEYS}
    cleaned, ch = _sanitize_json_value(open_part)
    if ch:
        manifest.update(cleaned)
        changed = True

    updated = dict(members)
    for path, data in members.items():
        if path == "manifest.json":
            continue
        # Pages are evidence: their words are never changed.
        if path != "cases.jsonl" and (path.startswith(("exhibits/", "library/")) or not _is_text_entry(path)):
            continue
        try:
            decoded = data.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            continue
        if path == "cases.jsonl":
            nt, ch = _sanitize_jsonl_text(decoded, members, repair_review)
        else:
            nt, ch = sanitize_attribution_text(decoded, "credits")
        if ch:
            nb = nt.encode("utf-8")
            updated[path] = nb
            hash_map[path] = hashlib.sha256(nb).hexdigest()
            changed = True

    if not changed:
        return None
    manifest[hash_field] = hash_map
    updated["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in sorted(updated):
            zf.writestr(name, updated[name])
    return buf.getvalue()
