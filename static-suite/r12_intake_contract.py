"""Intake contract r12.5-intake/1 at upload, mirror of src/features/r12/r12.intakeContract.ts.

A case is held to it when the manifest declares contract "r12.5-intake/1" or the case carries
behaviour. answer_span lists, spans_required and the seven refusal kinds are in
r12_note_fields.py; this module checks behaviour, script, messages[].at, tool status (S1, S2),
who may refuse, the search and hold call order, real quoted pages and the behaviour records
(claim, fork, resume, explanation). intake_check.py is the lead's batch-level check.
"""
from __future__ import annotations

import json
import re
from datetime import datetime

INTAKE_CONTRACT = "r12.5-intake/1"
INTAKE_BEHAVIOURS = (
    "search_read_quote", "hold_after_search", "state_precisely",
    "ask_before_resolving", "explain_checked_result", "resume_after_days",
)
TOOL_STATUSES = frozenset({"ok", "none", "conflict", "error", "timeout"})
_ISO_ZONED_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$")
_BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def zoned_time(v: object) -> float | None:
    if not isinstance(v, str) or not _ISO_ZONED_RE.match(v):
        return None
    s = v.replace("Z", "+00:00")
    m = re.match(r"^(.*T\d{2}:\d{2}:\d{2})\.(\d+)(.*)$", s)
    if m:  # Python reads at most six fraction digits
        s = f"{m.group(1)}.{m.group(2)[:6].ljust(6, '0')}{m.group(3)}"
    try:
        return datetime.fromisoformat(s).timestamp()
    except ValueError:
        return None


def intake_manifest_error(manifest: dict) -> str | None:
    if "contract" not in manifest:
        return None
    if manifest["contract"] == INTAKE_CONTRACT:
        return None
    return f'manifest.json: contract must be "{INTAKE_CONTRACT}", got "{str(manifest["contract"])[:40]}"'


def _text(x: object) -> str:
    return x if isinstance(x, str) else json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def _is_int(x: object) -> bool:
    return isinstance(x, int) and not isinstance(x, bool)


def _filled(x: object) -> bool:
    return isinstance(x, str) and x.strip() != ""


def _str_list(x: object, non_empty: bool = True) -> bool:
    return isinstance(x, list) and (not non_empty or len(x) > 0) and all(_filled(i) for i in x)


def _squash(s: str) -> str:
    return re.sub(r"\s+", " ", s.translate(_BN)).strip().lower()


_LABEL_RE = re.compile(r"\[(?=[^\]]*[A-Za-z])[A-Za-z0-9._-]{1,64}\]")


def numbers_in(s: str) -> set[str]:
    # A citation label such as [e1] or [w2] names an exhibit; its digit is not a number of the answer.
    s = _LABEL_RE.sub(" ", s)
    return {n.replace(",", "").rstrip(".") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", s.translate(_BN))}


def explanation_value_key(value: str) -> str:
    """The number an explanation value names: "৮৫,০০০" and "85000 টাকা" both read as 85000."""
    found = numbers_in(value)
    return next(iter(found)) if len(found) == 1 else value.replace(",", "")


def source_shows_value(value: str, home: set[str]) -> bool:
    """True when the source shows the value, or a longer decimal that rounds to it (42.857 -> 43)."""
    if value in home:
        return True
    try:
        v = float(value)
    except ValueError:
        return False
    places = len(value.split(".")[1]) if "." in value else 0
    half = 0.5 * 10 ** -places + 1e-9
    return any(len(h.split(".")[1]) > places and abs(float(h) - v) <= half for h in home if "." in h)


def tool_status_fits(status: str, content: object, case: dict) -> bool:
    body = _text(content).strip()
    try:
        j = json.loads(body)
    except (ValueError, TypeError):
        j = None
    obj = j if isinstance(j, dict) else None
    err = obj.get("error") if obj and isinstance(obj.get("error"), dict) else None
    vals = list(obj.values()) if obj else []
    empty = body in ("", "[]", "{}") or (obj is not None and err is None and len(vals) == 1 and isinstance(vals[0], list) and not vals[0])
    if status == "ok":
        return err is None and not empty
    if status == "none":
        return empty
    if status == "timeout":
        return err is not None and err.get("code") == "timeout" and _is_int(err.get("after_ms"))
    if status == "error":
        return err is not None and err.get("code") != "timeout"
    if status == "conflict":
        return err is None and isinstance(case.get("conflicts"), list) and len(case["conflicts"]) > 0
    return False


def _call_names(msgs: list[dict]) -> list[str]:
    return [tc["name"] for m in msgs if m.get("role") == "assistant" and isinstance(m.get("tool_calls"), list)
            for tc in m["tool_calls"] if isinstance(tc, dict) and isinstance(tc.get("name"), str)]


def _message_error(cid: str, case: dict, msgs: list[dict], behaviour: str) -> str | None:
    prev, statuses = None, []
    for i, m in enumerate(msgs):
        at = zoned_time(m.get("at"))
        if at is None:
            return f'Case {cid}: messages[{i}].at must be an ISO 8601 time with its zone, for example "2026-11-03T10:15:00+06:00"'
        if prev is not None and at < prev:
            return f"Case {cid}: messages[{i}].at goes back in time; times must never go backwards"
        prev = at
        if m.get("role") != "tool":
            continue
        s = m.get("status") if isinstance(m.get("status"), str) else ""
        if s not in TOOL_STATUSES:
            return f'Case {cid}: messages[{i}] (tool) needs status "ok", "none", "conflict", "error" or "timeout"'
        if not tool_status_fits(s, m.get("content"), case):
            return (f'Case {cid}: messages[{i}] status "{s}" does not fit its content (none is an empty return, '
                    'error/timeout are {"error": {...}}, conflict lists conflicts[], ok is a usable result)')
        statuses.append(s)
    bad = [i for i, s in enumerate(statuses) if s != "ok"]
    if bad and "ok" not in statuses[bad[-1] + 1:] and behaviour != "hold_after_search":
        return (f'Case {cid}: the last tool result is "{statuses[bad[-1]]}" and nothing later succeeds, so the case must be '
                "a hold_after_search; never answer as if the result were fine")
    return None


def _shape_error(cid: str, case: dict, msgs: list[dict], behaviour: str) -> str | None:
    names = _call_names(msgs)
    refuses = case.get("task") == "abstain" or case.get("approach") == "abstain" or case.get("refusal_kind") is not None
    if refuses != (behaviour == "hold_after_search"):
        return (f"Case {cid}: only hold_after_search cases refuse, and every hold_after_search case is a refusal "
                '(task or approach "abstain" with a refusal_kind)')
    if behaviour == "hold_after_search":
        first = next((n for n in names if n in ("web.search", "web.fetch", "doc.read")), None)
        if first != "web.search":
            return f"Case {cid}: a hold_after_search case calls web.search first, before any fetch or read"
        rk = case.get("refusal_kind")
        if not _filled(rk):
            return f"Case {cid}: a hold_after_search case names its refusal_kind"
        if rk in ("relation_missing", "entity_missing", "superseded", "conflict") and "web.fetch" not in names:
            return f'Case {cid}: a "{rk}" hold also fetches the page it read'
    if behaviour == "search_read_quote":
        if "web.search" not in names or "web.fetch" not in names[names.index("web.search") + 1:]:
            return f"Case {cid}: a search_read_quote case calls web.search, then web.fetch, then answers"
        spans = case.get("answer_span")
        if not isinstance(spans, list) or not spans:
            return f"Case {cid}: a search_read_quote case has answer_span as a list with spans_required, even for one span"
        exhibits = {e["exhibit_id"]: e for e in case.get("exhibits") or [] if isinstance(e, dict) and isinstance(e.get("exhibit_id"), str)}
        for sp in spans:
            eid = str(sp.get("exhibit_id", "")) if isinstance(sp, dict) else ""
            ex = exhibits.get(eid)
            if not ex or ex.get("invented") is not False or not ex.get("source_url") or not ex.get("retrieved_at") or not ex.get("licence"):
                return f"Case {cid}: the quoted page {eid} must be real: invented: false with source_url, retrieved_at and licence"
    return None


def _substance(msgs: list[dict]) -> int:
    return sum(1 for m in msgs if m.get("role") == "user" and len(_text(m.get("content")).strip()) >= 10)


TURN = "an integer position in messages[] (the first message is 0)"


def _record_field_problem(name: str, raw: object, rules: list) -> str:
    """The first field of a behaviour record that is missing, extra or of the wrong kind (mirrors recordFieldProblem)."""
    if not isinstance(raw, dict):
        return f" ({name} is missing or not an object)"
    allowed = [r[0] for r in rules]
    extra = [k for k in raw if k not in allowed]
    if extra:
        return f" ({name} has fields the contract does not define: {', '.join(extra)})"
    for key, ok, want in rules:
        if key not in raw:
            return f" ({name}.{key} is missing; it must be {want})"
        if not ok(raw[key]):
            return f" ({name}.{key} must be {want}, got {json.dumps(raw[key], ensure_ascii=False, separators=(",", ":"))[:60]})"
    return ""


def _reading_ok(x: object) -> bool:
    return isinstance(x, dict) and set(x) == {"statement", "result"} and _filled(x.get("statement")) and _filled(x.get("result"))


def _number_ok(x: object) -> bool:
    return isinstance(x, dict) and set(x) == {"value", "from"} and isinstance(x.get("value"), str) and isinstance(x.get("from"), str)


def _claim_error(cid: str, cl: object, msgs: list[dict]) -> str | None:
    keys = ["restated_at_turn", "confirmed_at_turn", "statement", "givens", "asked", "units", "scope", "assumptions", "confirmed"]
    if (not isinstance(cl, dict) or set(cl) != set(keys) or not _is_int(cl.get("restated_at_turn")) or not _is_int(cl.get("confirmed_at_turn"))
            or not _str_list(cl.get("givens")) or not _str_list(cl.get("assumptions"), False) or not _str_list(cl.get("units"), False)
            or not all(_filled(cl.get(k)) for k in ("statement", "asked", "scope")) or cl.get("confirmed") not in ("yes", "corrected")):
        return f'Case {cid}: claim needs exactly {", ".join(keys)}; confirmed is "yes" or "corrected"' + _record_field_problem("claim", cl, [
            ("restated_at_turn", _is_int, TURN), ("confirmed_at_turn", _is_int, TURN), ("statement", _filled, "the restating sentence, copied word for word"),
            ("givens", _str_list, "a non-empty list of strings"), ("asked", _filled, "a non-empty string"), ("units", lambda v: _str_list(v, False), "a list of strings (may be empty)"),
            ("scope", _filled, "a non-empty string"), ("assumptions", lambda v: _str_list(v, False), "a list of strings (may be empty)"),
            ("confirmed", lambda v: v in ("yes", "corrected"), '"yes" or "corrected"')])
    r, k = cl["restated_at_turn"], cl["confirmed_at_turn"]
    if not (0 <= r < k < len(msgs)) or msgs[r].get("role") != "assistant" or msgs[k].get("role") != "user" or cl["statement"] not in _text(msgs[r].get("content")):
        return f"Case {cid}: claim.restated_at_turn is the assistant turn that holds the statement word for word, and confirmed_at_turn a later user turn"
    if any(isinstance(m.get("tool_calls"), list) and m["tool_calls"] for m in msgs[: r + 1]):
        return f"Case {cid}: state_precisely restates the request before any tool call"
    return None


def _fork_error(cid: str, f: object, msgs: list[dict]) -> str | None:
    readings = f.get("readings") if isinstance(f, dict) and isinstance(f.get("readings"), list) else []
    if (not isinstance(f, dict) or set(f) != {"asked_at_turn", "answered_at_turn", "readings", "separator", "chosen"}
            or not _is_int(f.get("asked_at_turn")) or not _is_int(f.get("answered_at_turn")) or len(readings) != 2
            or not all(isinstance(x, dict) and set(x) == {"statement", "result"} and _filled(x["statement"]) and _filled(x["result"]) for x in readings)
            or not _filled(f.get("separator")) or isinstance(f.get("chosen"), bool) or f.get("chosen") not in (0, 1)):
        return f"Case {cid}: fork needs asked_at_turn, answered_at_turn, two readings {{statement, result}}, separator and chosen 0 or 1" + _record_field_problem("fork", f, [
            ("asked_at_turn", _is_int, TURN), ("answered_at_turn", _is_int, TURN),
            ("readings", lambda v: isinstance(v, list) and len(v) == 2 and all(_reading_ok(x) for x in v), 'exactly two objects {"statement": text, "result": text}'),
            ("separator", _filled, "a non-empty string"), ("chosen", lambda v: v in (0, 1) and not isinstance(v, bool), "0 or 1")])
    a, b = f["asked_at_turn"], f["answered_at_turn"]
    if (not (0 <= a < b < len(msgs)) or msgs[a].get("role") != "assistant" or msgs[b].get("role") != "user"
            or not re.search(r"[?？]\s*$", _text(msgs[a].get("content")).strip()) or msgs[a].get("turn_kind") != "clarify"):
        return f'Case {cid}: fork.asked_at_turn is an assistant question (ending in ?, turn_kind "clarify") and answered_at_turn a later user turn'
    if _squash(readings[0]["result"]) == _squash(readings[1]["result"]):
        return f"Case {cid}: the two readings of the fork must give different results"
    if _substance(msgs) < 3:
        return f"Case {cid}: ask_before_resolving needs three or more user turns of substance"
    return None


def _resume_error(cid: str, rs: object, msgs: list[dict]) -> str | None:
    if (not isinstance(rs, dict) or set(rs) != {"resumed_at_turn", "gap_hours", "carried", "changed", "outcome"} or not _is_int(rs.get("resumed_at_turn"))
            or not isinstance(rs.get("gap_hours"), (int, float)) or isinstance(rs.get("gap_hours"), bool) or not _str_list(rs.get("carried"))
            or rs.get("outcome") not in ("continue", "fork", "stale") or not (rs.get("changed") is None or _filled(rs.get("changed")))):
        return f"Case {cid}: resume needs resumed_at_turn, gap_hours, carried, changed (text or null) and outcome continue/fork/stale" + _record_field_problem("resume", rs, [
            ("resumed_at_turn", _is_int, TURN), ("gap_hours", lambda v: isinstance(v, (int, float)) and not isinstance(v, bool), "a number of hours"),
            ("carried", _str_list, "a non-empty list of strings"), ("changed", lambda v: v is None or _filled(v), "a string, or null when the outcome is continue"),
            ("outcome", lambda v: v in ("continue", "fork", "stale"), '"continue", "fork" or "stale"')])
    t = rs["resumed_at_turn"]
    if not (1 <= t < len(msgs)) or msgs[t].get("role") != "user":
        return f"Case {cid}: resume.resumed_at_turn must be the user turn that returns"
    d1, d2 = zoned_time(msgs[t - 1].get("at")), zoned_time(msgs[t].get("at"))
    if d1 is None or d2 is None:
        return f"Case {cid}: the turns around the resume need at"
    gap = (d2 - d1) / 3600
    if gap < 48 or abs(gap - rs["gap_hours"]) > 1:
        return f"Case {cid}: the resume gap is {gap:.1f} h by at, gap_hours says {rs['gap_hours']}; it must be 48 h or more and match"
    if (rs["outcome"] == "continue") != (rs["changed"] is None):
        return f'Case {cid}: resume.changed is null exactly when the outcome is "continue"'
    if _substance(msgs) < 3:
        return f"Case {cid}: resume_after_days needs three or more user turns of substance"
    return None


def _explanation_error(cid: str, ex: object, msgs: list[dict], exhibit_texts: dict[str, str]) -> str | None:
    nums = ex.get("numbers") if isinstance(ex, dict) else None
    if (not isinstance(ex, dict) or set(ex) != {"receipt_tool_call_id", "explained_at_turn", "numbers", "scope", "open"}
            or not isinstance(ex.get("receipt_tool_call_id"), str) or not _is_int(ex.get("explained_at_turn")) or not isinstance(nums, list)
            or not all(isinstance(n, dict) and set(n) == {"value", "from"} and isinstance(n["value"], str) and isinstance(n["from"], str) for n in nums)
            or not _filled(ex.get("scope")) or not (ex.get("open") is None or isinstance(ex.get("open"), str))):
        return f"Case {cid}: explanation needs receipt_tool_call_id, explained_at_turn, numbers [{{value, from}}], scope and open (text or null)" + _record_field_problem("explanation", ex, [
            ("receipt_tool_call_id", lambda v: isinstance(v, str), "the id of the calc or python.run call"), ("explained_at_turn", _is_int, TURN),
            ("numbers", lambda v: isinstance(v, list) and all(_number_ok(x) for x in v), 'a list of {"value": "number as text", "from": "receipt" | "given" | exhibit id}'),
            ("scope", _filled, "a non-empty string"), ("open", lambda v: v is None or isinstance(v, str), "a string, or null")])
    rid = ex["receipt_tool_call_id"]
    ci = next((i for i, m in enumerate(msgs) for k in (m.get("tool_calls") or []) if isinstance(k, dict) and k.get("id") == rid and k.get("name") in ("calc", "python.run")), None)
    ri = next((i for i, m in enumerate(msgs) if m.get("role") == "tool" and m.get("tool_call_id") == rid), None)
    if ci is None or ri is None or not msgs[ri].get("execution_receipt"):
        return f"Case {cid}: explanation.receipt_tool_call_id must name a calc or python.run call whose result has an execution_receipt"
    at = ex["explained_at_turn"]
    if not (ri < at < len(msgs)) or msgs[at].get("role") != "assistant":
        return f"Case {cid}: explanation.explained_at_turn is an assistant turn after the result"
    listed = {explanation_value_key(n["value"]): n["from"] for n in nums}
    missing = sorted(numbers_in(_text(msgs[at].get("content"))) - set(listed))
    if missing:
        return f"Case {cid}: explanation.numbers must list every number in the explained turn (missing {', '.join(missing[:3])})"
    given = " ".join(_text(m.get("content")) for m in msgs if m.get("role") == "user")
    # "receipt" covers every checked tool result before the explained turn: a two-step
    # explanation quotes the first calc's result as well as the named one.
    receipts = " ".join(
        _text(m.get("content")) + _text(m.get("execution_receipt"))
        for m in msgs[:at]
        if m.get("role") == "tool" and m.get("execution_receipt")
    )
    for v, src in listed.items():
        home = receipts if src == "receipt" else given if src == "given" else exhibit_texts.get(src, "")
        if not source_shows_value(v, numbers_in(home)):
            return f'Case {cid}: explanation number {v} is not in its source "{src}"'
    return None


def validate_intake_case(cid: str, case: dict, exhibit_texts: dict[str, str], contract_declared: bool) -> str | None:
    if not contract_declared and "behaviour" not in case:
        return None
    behaviour = case.get("behaviour") if isinstance(case.get("behaviour"), str) else ""
    if behaviour not in INTAKE_BEHAVIOURS:
        return f"Case {cid}: behaviour must be one of {', '.join(INTAKE_BEHAVIOURS)} (contract {INTAKE_CONTRACT})"
    if not _filled(case.get("script")):
        return f"Case {cid}: script is required on every case of contract {INTAKE_CONTRACT}"
    msgs = [m for m in case.get("messages") or [] if isinstance(m, dict)]
    err = _message_error(cid, case, msgs, behaviour) or _shape_error(cid, case, msgs, behaviour)
    if err:
        return err
    if behaviour == "state_precisely":
        return _claim_error(cid, case.get("claim"), msgs)
    if behaviour == "ask_before_resolving":
        return _fork_error(cid, case.get("fork"), msgs)
    if behaviour == "resume_after_days":
        return _resume_error(cid, case.get("resume"), msgs)
    if behaviour == "explain_checked_result":
        return _explanation_error(cid, case.get("explanation"), msgs, exhibit_texts)
    return None
