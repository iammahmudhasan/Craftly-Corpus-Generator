"""Structural validation for V21 §8.7 and Table 20.1. Source truth remains a separate review."""
import math
import re

FORMAT = "craftly.alphabet.presentation.reference.v1"
TYPES = set(("heading paragraph list metric metric_group comparison_bar table chart math diagram "
             "status callout timeline workflow artifact clarification action_list").split())


def need(test, message):
    if not test:
        raise ValueError("CHAT present: " + message)


def text(value):
    return isinstance(value, str) and bool(value.strip())


def texts(value):
    return isinstance(value, list) and all(text(item) for item in value)


def checked_table(columns, rows, labels):
    need(texts(columns) and columns and isinstance(rows, list) and rows
         and all(isinstance(row, list) and len(row) == len(columns)
                 and all(cell is None or isinstance(cell, (str, int, float, bool)) for cell in row)
                 for row in rows), "table columns and aligned data rows required")
    need(isinstance(labels, list) and all(type(i) is int and 0 <= i < len(columns) for i in labels)
         and len(set(labels)) == len(labels), "invalid table label columns")


def metric(item):
    need(isinstance(item, dict) and all(text(item.get(k)) for k in ("label", "value", "display"))
         and all(text(item[k]) for k in ("unit", "period") if k in item), "invalid metric")


def plain_content(value):
    """Block data is displayed as inert content. Reject explicit executable markup and remote chart data."""
    if isinstance(value, dict):
        for key, item in value.items():
            need(key.lower() not in {"html", "javascript", "script", "onload", "onclick"}, "executable content")
            plain_content(item)
    elif isinstance(value, list):
        for item in value:
            plain_content(item)
    elif isinstance(value, str):
        need(not re.search(r"</?(?:script|iframe|img|html|body|a|div|p|svg|style|object|embed|button|table|span)\b[^>]*>"
                           r"|javascript\s*:", value, re.IGNORECASE), "executable markup or HTML")
    elif isinstance(value, float):
        need(math.isfinite(value), "nonfinite number")


def block_content(kind, c):
    need(isinstance(c, dict) and c, "typed content object required")
    plain_content(c)
    if kind in {"heading", "paragraph"}:
        need(text(c.get("text")), "missing finished text")
    elif kind == "list":
        need(texts(c.get("items")) and c["items"], "missing list items")
    elif kind == "metric":
        metric(c)
    elif kind == "metric_group":
        need(isinstance(c.get("items"), list) and c["items"], "metric items required")
        for item in c["items"]:
            metric(item)
    elif kind == "comparison_bar":
        cats, values = c.get("categories"), c.get("values")
        need(texts(cats) and cats and isinstance(values, list) and len(cats) == len(values)
             and all(text(x) or type(x) in (int, float) for x in values)
             and text(c.get("unit")) and type(c.get("baseline")) in (int, float) and c["baseline"] == 0,
             "comparison bars require matching categories, values, unit and zero baseline")
    elif kind == "table":
        checked_table(c.get("columns"), c.get("rows"), c.get("label_columns"))
    elif kind == "chart":
        spec, table = c.get("spec"), c.get("data_table")
        need(isinstance(spec, dict) and text(c.get("alt")) and isinstance(spec.get("data"), dict)
             and isinstance(spec["data"].get("values"), list) and spec["data"]["values"]
             and "url" not in spec["data"], "chart requires inline data and alt text")
        need(isinstance(table, (dict, list)) and table, "chart requires its data table")
        if isinstance(table, list):
            checked_table(table[0], table[1:], c.get("label_columns", []))
        else:
            checked_table(table.get("columns"), table.get("rows"), table.get("label_columns", c.get("label_columns", [])))
        mark = spec.get("mark")
        need(bool(mark) or any(k in spec for k in ("layer", "facet", "repeat", "concat", "vconcat", "hconcat")),
             "chart requires a Vega-Lite mark or composition")
        if mark == "bar" or isinstance(mark, dict) and mark.get("type") == "bar":
            encoding = spec.get("encoding", {})
            need(isinstance(encoding, dict), "invalid chart encoding")
            for axis in encoding.values():
                if isinstance(axis, dict) and axis.get("type") == "quantitative":
                    scale = axis.get("scale", {})
                    need(isinstance(scale, dict) and scale.get("zero") is not False, "chart bar scale excludes zero")
                    domain = scale.get("domain")
                    if isinstance(domain, list) and domain and all(type(n) in (float, int) for n in domain):
                        need(min(domain) <= 0 <= max(domain), "chart bar domain excludes zero")
    elif kind in {"math", "diagram"}:
        need(text(c.get("latex" if kind == "math" else "mermaid", c.get("source")))
             and text(c.get("text")), "visual source and plain text required")
    elif kind in {"status", "callout"}:
        need(c.get("state") in ("held", "info", "caution") and text(c.get("text")), "invalid status or callout")
    elif kind in {"workflow", "timeline", "action_list"}:
        name = {"workflow":"stages", "timeline":"events", "action_list":"actions"}[kind]
        items = c.get(name, c.get("items", c.get("steps")))
        need(isinstance(items, list) and items and all(isinstance(i, dict) and i for i in items),
             "ordered structured " + name + " required")
    elif kind == "artifact":
        need(text(c.get("handle")) and text(c.get("state")), "artifact handle and state required")
    elif kind == "clarification":
        need(text(c.get("question", c.get("text"))), "clarifying question required")


def validate(payload, target, parse, *, language=None, obligations=None):
    """Validate the rendering frame. Callers pass their strict JSON loader and any turn-local obligations."""
    if payload.get("format") != FORMAT:
        legacy = parse(target)
        need(isinstance(legacy, (dict, list)), "presentation must contain typed blocks")
        return
    # The portable array works with historical whole-JSON readers. The casebook also
    # prints each of those same objects on its own line. Keep the exact target bytes for custody.
    if target.lstrip().startswith("["):
        objects = parse(target)
    else:
        lines = target.removesuffix("\n").split("\n")
        need(all(line.strip() for line in lines), "blank reference object line")
        objects = [parse(line) for line in lines]
    need(isinstance(objects, list) and len(objects) >= 2, "header and at least one typed block required")
    header = objects[0]
    need(isinstance(header, dict) and set(header) == {"schema", "language", "audience", "purpose", "result_state", "fallback"}
         and header["schema"] == FORMAT and header["language"] in ("bn", "en")
         and (language is None or header["language"] == language)
         and text(header["audience"]) and header["audience"] == payload.get("audience") and text(header["purpose"])
         and header["result_state"] in ("RELEASE", "PARTIAL", "HOLD") and header["fallback"] == "answer",
         "invalid reference header or mismatched audience/language")
    plain_content(header)
    ids = set()
    by_obligation = {}
    for block in objects[1:]:
        need(isinstance(block, dict) and set(block) == {"id", "type", "obligation_ids", "content"}
             and text(block["id"]) and block["id"] not in ids and text(block["type"]) and block["type"] in TYPES,
             "invalid or duplicate block")
        ids.add(block["id"])
        refs = block["obligation_ids"]
        need(texts(refs) and len(refs) == len(set(refs)), "invalid obligation references")
        kind, content = block["type"], block["content"]
        block_content(kind, content)
        held = kind in {"status", "callout"} and content["state"] == "held"
        for ref in refs:
            by_obligation.setdefault(ref, set()).add(held)
    need(all(len(states) == 1 for states in by_obligation.values()), "held obligation shown as released")
    if obligations is None:
        state = payload.get("verified_state")
        if isinstance(state, dict) and isinstance(state.get("obligations"), list):
            visible = state["obligations"]
            if all(isinstance(ob, dict) and text(ob.get("obl_id", ob.get("slot"))) for ob in visible):
                obligations = visible
    if obligations is not None:
        # Older ledgers may only identify obligations by slot. Explicit obligation IDs take precedence.
        scope = {o.get("obl_id", o.get("slot")):o.get("state") for o in obligations}
        need(set(scope) == set(by_obligation), "missing or foreign obligation")
        for ref, state in scope.items():
            if state == "held":
                need(by_obligation[ref] == {True}, "held obligation shown as released")
