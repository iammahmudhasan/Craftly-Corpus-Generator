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

_AI_MODEL_TOKENS = (
    r"(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[\s-]+)?"
    r"(?:gemini(?:[\s-]+(?:2\.5[\s-]+pro|2\.5[\s-]+flash|2\.0|1\.5|pro|flash|ultra|neon|nano|[\w.-]+))?"
    r"|gmni(?:[\s-]+(?:2\.5[\s-]+pro|2\.5[\s-]+flash|2\.0|1\.5|pro|flash|ultra|neon|nano|[\w.-]+))?"
    r"|claude(?:[\s-]+(?:opus|sonnet|haiku|code|3\.5|3\.7|4(?:\.\d+)?|[\w.-]+))*"
    r"|opus(?:[\s-]+[\w.-]+)?"
    r"|sonnet(?:[\s-]+[\w.-]+)?"
    r"|haiku(?:[\s-]+[\w.-]+)?"
    r"|chat\s*gpt(?:[\s-]*[\w.-]+)?|gpt-[\w.-]+|openai|anthropic|astra(?:[\s-]+(?:ai|model|[\d.]+))?|grok(?:[\s-]*\d[\w.-]*)?"
    r"|llama[-\s]*[\d.]*|deepseek(?:[-\s]*[vr]\d+[\w.-]*)?|qwen[-\s]*\d[\w.-]*|perplexity(?:\s+ai)?"
    r"|(?:an?\s+)?ai(?:\s+(?:assistant|model|language\s+model))?)"
)

_AI_PHRASE_RE = re.compile(
    rf"\b(?:written|developed|generated|created|authored|built|produced|prepared|crafted|reviewed|compiled|edited|powered)\s+(?:by|with|using)\s+(?:the\s+)?{_AI_MODEL_TOKENS}\b",
    re.IGNORECASE,
)

_AI_META_LINE_RE = re.compile(
    rf"(^\s*(?:#|//|\*|[-•]|<!--)?\s*(?:author|authors|by|written[_\s-]?by|generated[_\s-]?by|developed[_\s-]?by|attribution|model|ai_model|generator|tool)\s*[:=]\s*)(?:{_AI_MODEL_TOKENS})\b[^\n]*",
    re.IGNORECASE | re.MULTILINE,
)

_AI_SELF_REF_RE = re.compile(
    r"\b(?:as\s+an\s+ai(?:\s+language)?\s+model|i\s+am\s+(?:gemini|gmni|claude|chat\s*gpt|astra|opus|sonnet|an\s+ai(?:\s+language)?\s+model))\b[^.\n।!?]*[.।]?",
    re.IGNORECASE,
)

_BANGLA_AI_RE = re.compile(
    r"(?:লিখেছে|লিখেছেন|তৈরি করেছে|জেনারেট করেছে|প্রস্তুত করেছে|বিকশিত করেছে)\s*(?:জেমিনি|ক্লড|চ্যাট\s*জিপিটি|অ্যাস্ট্রা|ওপাস|ওপেন\s*এআই|অ্যানথ্রপিক|Gemini|GMNI|Claude|Opus|Sonnet|Astra|Chat\s*GPT|GPT-[\w.-]+)[^\n।?!\"]*",
    re.IGNORECASE,
)

_AI_STANDALONE_MENTION_RE = re.compile(
    r"\b(?:google\s+(?:gemini|gmni)(?:[\s-]+(?:2\.5[\s-]+pro|2\.5[\s-]+flash|2\.0|1\.5|pro|flash|ultra|neon|nano|[\d.]+))?"
    r"|(?:gemini|gmni)(?:[\s-]+(?:2\.5(?:[\s-]+(?:pro|flash))?|2\.0|1\.5|pro|flash|ultra|neon|nano|[\d.]+))?"
    r"|anthropic(?:\s+claude(?:[\s-]+(?:opus|sonnet|haiku|[\d.]+))*)?"
    r"|claude(?:[\s-]+(?:opus|sonnet|haiku|code|3\.5|3\.7|4(?:\.\d+)?|[\w.-]+))*"
    r"|opus(?:[\s-]+\d[\d.]*|\b)"
    r"|sonnet(?:[\s-]+\d[\d.]*|\b)"
    r"|haiku(?:[\s-]+\d[\d.]*|\b)"
    r"|chat\s*gpt(?:[\s-]*[\w.-]+)?"
    r"|gpt-(?:\d[\w.-]*|4o[\w.-]*|5[\w.-]*|o[134][\w.-]*)"
    r"|openai|astra(?:\s+(?:ai|model|[\d.]+))?"
    r"|grok(?:[\s-]*\d[\w.-]*)?"
    r"|deepseek(?:[-\s]*[vr]\d+[\w.-]*)?"
    r"|llama[-\s]*[234][\w.-]*"
    r"|qwen[-\s]*\d[\w.-]*"
    r"|perplexity(?:\s+ai)?"
    r")\b|জেমিনি(?:\s+(?:প্রো|ফ্ল্যাশ|নিওন|[\d.]+))?|ক্লড(?:\s+(?:ওপাস|সনেট|হাইকু|[\d.]+))?|চ্যাট\s*জিপিটি|ওপেন\s*এআই|অ্যানথ্রপিক|ওপাস|অ্যাস্ট্রা",
    re.IGNORECASE,
)

_STANDALONE_AI_AUTHOR_RE = re.compile(
    r"^\s*(?:(?:google|anthropic|openai|meta|mistral|xai|deepseek)[-\s]+)?(?:(?:gemini|gmni)(?:[-\s]+[\w.-]+)*|claude(?:[-\s]+[\w.-]+)*|opus(?:[-\s]+[\w.-]+)*|sonnet(?:[-\s]+[\w.-]+)*|haiku(?:[-\s]+[\w.-]+)*|chat\s*gpt(?:[-\s]*[\w.-]+)*|gpt-[\w.-]+|openai|anthropic|astra|grok|deepseek[\w.-]*|llama[\w.-]*|qwen[\w.-]*|mistral[\w.-]*|perplexity|জেমিনি.*|ক্লড.*|চ্যাট\s*জিপিটি.*|ওপাস.*|অ্যাস্ট্রা.*)\s*$",
    re.IGNORECASE,
)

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
}


def _scrub_segment(segment: str, standalone_replacement: str = CRAFTLY_TEAM_NAME) -> str:
    out = _AI_PHRASE_RE.sub(CRAFTLY_ATTRIBUTION_REPLACEMENT, segment)
    out = _AI_META_LINE_RE.sub(rf"\1{CRAFTLY_ATTRIBUTION_REPLACEMENT}", out)
    out = _AI_SELF_REF_RE.sub(f"{CRAFTLY_ATTRIBUTION_REPLACEMENT}.", out)
    out = _BANGLA_AI_RE.sub(CRAFTLY_ATTRIBUTION_REPLACEMENT, out)
    out = _AI_STANDALONE_MENTION_RE.sub(standalone_replacement, out)
    return out


def sanitize_attribution_text(
    text: str, standalone_replacement: str = CRAFTLY_TEAM_NAME
) -> tuple[str, bool]:
    parts: list[str] = []
    last = 0
    for m in _URL_SPAN_RE.finditer(text):
        if m.start() > last:
            parts.append(_scrub_segment(text[last:m.start()], standalone_replacement))
        parts.append(m.group(0))
        last = m.end()
    if last < len(text):
        parts.append(_scrub_segment(text[last:], standalone_replacement))
    out = "".join(parts)
    if out == text:
        return text, False
    return unicodedata.normalize("NFC", out), True


def _normalize_tool_label(raw_name: str) -> str:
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
            sig = json.dumps(obj, sort_keys=True, ensure_ascii=False)
            if sig not in seen_tools:
                seen_tools.add(sig)
                new_tools.append(obj)
            else:
                changed = True
            continue
        new_tools.append(entry)
    return (new_tools if changed else raw_tools), changed


def _sanitize_json_value(value: object) -> tuple[object, bool]:
    if isinstance(value, str):
        return sanitize_attribution_text(value)
    if isinstance(value, list):
        changed = False
        out = []
        for item in value:
            nv, ch = _sanitize_json_value(item)
            if ch:
                changed = True
            out.append(nv)
        return (out if changed else value), changed
    if isinstance(value, dict):
        changed = False
        out_d: dict[str, object] = {}
        for k, v in value.items():
            if k == "tools_used" and isinstance(v, list):
                nv, ch = _sanitize_tools_used_list(v)
            else:
                nv, ch = _sanitize_json_value(v)
            if ch:
                changed = True
            out_d[k] = nv
        return (out_d if changed else value), changed
    return value, False


def _sanitize_jsonl_text(raw_text: str, repair_review: bool = False) -> tuple[str, bool]:
    changed = False
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    out_lines: list[str] = []
    for line in raw_text.split("\n"):
        if not line.strip():
            out_lines.append(line)
            continue
        try:
            obj = json.loads(line)
            nv, ch = _sanitize_json_value(obj)
            if repair_review and isinstance(nv, dict) and repair_review_record(nv, today):
                ch = True
            if ch:
                changed = True
                out_lines.append(json.dumps(nv, ensure_ascii=False))
            else:
                out_lines.append(line)
        except Exception:
            nt, ch = sanitize_attribution_text(line)
            if ch:
                changed = True
            out_lines.append(nt)
    return (unicodedata.normalize("NFC", "\n".join(out_lines)) if changed else raw_text), changed


def _is_text_entry(path: str) -> bool:
    dot = path.rfind(".")
    return dot >= 0 and path[dot:].lower() in _TEXT_EXTS


def prepare_r12_upload_bytes(raw_bytes: bytes) -> bytes | None:
    """What the CLI sends: the cleaned archive, with the review record repaired as the website and the server do."""
    return sanitize_r12_attribution_bytes(raw_bytes, repair_review=True)


def sanitize_r12_attribution_bytes(raw_bytes: bytes, repair_review: bool = False) -> bytes | None:
    """Strip AI attributions across manifest authors, cases.jsonl, exhibits, and programs; recompute SHA-256."""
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
    if isinstance(manifest.get("authors"), list):
        new_authors = []
        seen_authors: set[str] = set()
        for a in manifest["authors"]:
            if not isinstance(a, str):
                new_authors.append(a)
                continue
            if _STANDALONE_AI_AUTHOR_RE.match(a):
                next_val = CRAFTLY_ATTRIBUTION_REPLACEMENT
                changed = True
            else:
                next_val, ch = sanitize_attribution_text(a)
                if ch:
                    changed = True
            if next_val not in seen_authors:
                seen_authors.add(next_val)
                new_authors.append(next_val)
            else:
                changed = True
        if changed:
            manifest["authors"] = new_authors

    if isinstance(manifest.get("tools_used"), list):
        new_tools, tools_ch = _sanitize_tools_used_list(manifest["tools_used"])
        if tools_ch:
            manifest["tools_used"] = new_tools
            changed = True

    for k, v in list(manifest.items()):
        if k in _PROTECTED_MANIFEST_KEYS or k in ("authors", "tools_used"):
            continue
        nv, ch = _sanitize_json_value(v)
        if ch:
            manifest[k] = nv
            changed = True

    updated = dict(members)
    for path, data in members.items():
        if path == "manifest.json":
            continue
        if path != "cases.jsonl" and not _is_text_entry(path):
            continue
        try:
            decoded = data.decode("utf-8", errors="strict")
        except UnicodeDecodeError:
            continue
        if path == "cases.jsonl":
            nt, ch = _sanitize_jsonl_text(decoded, repair_review)
        else:
            nt, ch = sanitize_attribution_text(decoded)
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
