#!/usr/bin/env python3
"""Intake check for contract r12.5-intake/1. Python 3 standard library only. Reads zips, never runs anything in them.

    python3 -I intake_check.py /path/to/folder-of-zips [report.json]

Prints a rule table, then the "shape of the batch" (reported, never a failure), then READY only when no case fails.
Writes failures.csv beside the report (default report: report.json in the current folder).
Repeats are tested against prior-hashes-to-011414.txt when it sits beside this file (or PRIOR_HASHES env var); otherwise D1 is "not run".
"""
import collections, csv, datetime, hashlib, json, os, re, statistics, sys, unicodedata, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
BEHAVIOURS = ["search_read_quote", "hold_after_search", "state_precisely", "ask_before_resolving", "explain_checked_result", "resume_after_days"]
SCRIPTS = ["bn", "latin", "romanised", "mixed"]
STATUSES = ["ok", "none", "conflict", "error", "timeout"]
REFUSALS = ["relation_missing", "entity_missing", "conflict", "superseded", "empty_return", "tool_error", "timeout"]
REF_STATUS = {"conflict": "conflict", "empty_return": "none", "tool_error": "error", "timeout": "timeout"}
FINDINGS = ["clean", "quote_wrong", "answer_wrong", "unnatural_language", "question_leaks_answer", "refusal_not_justified"]
TASKS = {"research.web", "documents.read", "documents.create", "tools.chain", "code.write", "code.debug", "reasoning.math", "output.structured",
         "conversation.multiturn", "discovery.search", "safety.injection", "abstain"}
KINDS = {"document", "web_page", "table", "log"}
CHECKS = {"exact", "number", "json_schema", "program_tests", "citations"}
INVISIBLE = re.compile("[\ufeff\u00ad\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]")
BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")

RULES = [  # id, what it tests
    ("M1", "manifest format_version is r12.1-zip/1 (unchanged)"), ("M2", "manifest contract is r12.5-intake/1"),
    ("F1", "behaviour is one of the six values"), ("F2", "script is bn, latin, romanised or mixed"), ("F3", "split is train or sealed"),
    ("F4", "every message has at: ISO 8601 with zone"), ("F5", "at never goes backwards"), ("F6", "every tool message has a status of the five"),
    ("S1", "status is true for the content (none empty, error/timeout shaped, conflict lists conflicts[], ok is not a failure)"),
    ("S2", "after a last non-ok result the case is a hold (never answers as if fine)"),
    ("Q1", "search: user, web.search, web.fetch, then a final answer, in that order"), ("Q2", "search: quoted exhibit real (invented false, source_url, retrieved_at, licence)"),
    ("Q3", "search: answer_span is a list of {exhibit_id,char_start,char_end,occurrence} with valid ints"), ("Q4", "search: exhibit text at the span is nonempty and is quoted in the final answer"),
    ("Q5", "search: occurrence is the 1-based position of that text in the exhibit"), ("Q6", "search: spans_required one/all/any and the span count fits it"),
    ("H1", "hold: web.search comes first (and web.fetch for the page kinds)"), ("H2", "hold: refusal_kind is one of the seven values"),
    ("H3", "hold: the case holds what its refusal_kind needs (status, conflicts[], superseded fact)"), ("H4", "hold: refusal_kind only on hold cases; every refusal case is a hold"),
    ("P1", "state_precisely: claim fields, restated turn is the assistant before any tool call, statement copied from it, user confirms after"),
    ("A1", "ask_before_resolving: fork fields, question turn ends with ? and has turn_kind clarify, reply is a user turn after it, two readings with different results, chosen 0 or 1, 3+ user turns"),
    ("R1", "resume_after_days: resume fields, gap_hours 48+ and equal to the at gap, outcome fits changed, 3+ user turns"),
    ("E1", "explain_checked_result: receipt call exists with a receipt, explained turn after it, every number in that turn listed with a true source"),
    ("RV1", "review.verdict is approved or needs_fix"), ("RV2", "no case that fails another rule is approved"), ("RS1", "review-sheet.csv beside the zips: columns, readers differ, findings valid"),
    ("RS2", "review sheet: 200 cases (100 bn, 100 other), or every case if the batch has under 200; each case in the batch"),
    ("C1", "quotes (citations, passages, noise) equal the exhibit text at char_start:char_end"), ("D1", "no repeat of an earlier archive (prior-hash list)"), ("D2", "no repeat inside the batch"),
    ("T1", "no template above 2% of the batch (and at least 3 cases)"), ("X1", "every refusal calls web.search before it refuses"),
    ("V1", "zip opens, safe paths, manifest.json and cases.jsonl present (old layout fails)"), ("V2", "case_count matches; listed sha256 match; no duplicate case_id"),
    ("V3", "messages well formed: roles, calls paired with results, final answer, a user turn"), ("V4", "case fields, task, language, difficulty, exhibit files and kinds"),
    ("V5", "the case answer passes its own check"), ("V6", "no broken or invisible characters, text NFC"),
]
RULE_IDS = [r for r, _ in RULES]


def norm(s):
    return re.sub(r"\W+", " ", unicodedata.normalize("NFKC", s or "").lower()).strip()


def h16(s):
    return hashlib.sha1(norm(s).encode()).hexdigest()[:16]


def squash(s):
    return re.sub(r"\s+", " ", s.translate(BN)).strip().casefold()


def txt(x):
    return x if isinstance(x, str) else json.dumps(x, ensure_ascii=False)


def numbers(s):
    # A citation label such as [e1] or [w2] names an exhibit; its digit is not a number of the answer.
    s = re.sub(r"\[(?=[^\]]*[A-Za-z])[A-Za-z0-9._-]{1,64}\]", " ", s)
    return {n.replace(",", "").rstrip(".") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", s.translate(BN))}


def isoz(s):
    try:
        d = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo is not None else None
    except Exception:
        return None


def isint(x):
    return isinstance(x, int) and not isinstance(x, bool)


def strs(x, nonempty=True):
    return isinstance(x, list) and (x or not nonempty) and all(isinstance(i, str) and i.strip() for i in x)


class Ctx:
    def __init__(self, arch):
        self.arch, self.fails = arch, []

    def fail(self, cid, rule, hint):
        self.fails.append((self.arch, cid, rule, str(hint)[:90]))


def load(path, ctx, out):
    try:
        z = zipfile.ZipFile(path)
        names = [i.filename for i in z.infolist() if not i.is_dir()]
        for n in names:
            if n.startswith("/") or ".." in n.split("/") or "\\" in n or ":" in n.split("/")[0]:
                ctx.fail("", "V1", "unsafe path"); return None
        if "cases.jsonl" not in names or "manifest.json" not in names:
            ctx.fail("", "V1", "needs manifest.json and cases.jsonl (old layout)"); return None
        files = {n: z.read(n) for n in names}
        man = json.loads(files["manifest.json"])
        cases = []
        for line in files["cases.jsonl"].decode("utf-8").split("\n"):
            if line.strip():
                cases.append(json.loads(line))
        return man, cases, files
    except Exception as e:
        ctx.fail("", "V1", "%s: %s" % (type(e).__name__, e)); return None


def exhibit_texts(case, files):
    t = {}
    for e in case.get("exhibits") or []:
        if isinstance(e, dict):
            p = e.get("text_path") or e.get("path") or ""
            t[e.get("exhibit_id")] = files[p].decode("utf-8", "replace") if p in files else None
    return t


def check_manifest(man, cases, files, ctx):
    if not isinstance(man, dict):
        ctx.fail("", "V1", "manifest not an object"); return
    if man.get("format_version") != "r12.1-zip/1": ctx.fail("", "M1", man.get("format_version"))
    if man.get("contract") != "r12.5-intake/1": ctx.fail("", "M2", man.get("contract"))
    if man.get("case_count") != len(cases): ctx.fail("", "V2", "case_count %s != %s" % (man.get("case_count"), len(cases)))
    hs = man.get("sha256")
    if isinstance(hs, dict):
        for n, d in hs.items():
            if n not in files: ctx.fail("", "V2", "listed file missing " + n)
            elif hashlib.sha256(files[n]).hexdigest() != str(d).split(":")[-1]: ctx.fail("", "V2", "sha256 differs " + n)
    ids = collections.Counter(c.get("case_id") for c in cases if isinstance(c, dict))
    for i, n in ids.items():
        if n > 1: ctx.fail(i, "V2", "duplicate case_id")


def check_messages(c, cid, ctx):
    msgs = c.get("messages")
    if not isinstance(msgs, list) or not msgs or not all(isinstance(m, dict) for m in msgs):
        ctx.fail(cid, "V3", "messages missing"); return False
    open_, bad = {}, False
    for i, m in enumerate(msgs):
        if m.get("role") not in ("system", "user", "assistant", "tool"): ctx.fail(cid, "V3", "role at %d" % i); bad = True
        if not isinstance(m.get("content"), (str, type(None))): ctx.fail(cid, "V3", "content type at %d" % i); bad = True
        for call in m.get("tool_calls") or []:
            if m.get("role") != "assistant" or not isinstance(call, dict) or not call.get("id") or not call.get("name") or not isinstance(call.get("arguments"), dict) or call["id"] in open_:
                ctx.fail(cid, "V3", "malformed call at %d" % i); bad = True; continue
            open_[call["id"]] = False
        if m.get("role") == "tool":
            if m.get("tool_call_id") not in open_: ctx.fail(cid, "V3", "result without call at %d" % i); bad = True
            else: open_[m["tool_call_id"]] = True
    for r, a in open_.items():
        if not a: ctx.fail(cid, "V3", "call without result " + r); bad = True
    if msgs[-1].get("role") != "assistant" or not (msgs[-1].get("content") or "").strip(): ctx.fail(cid, "V3", "no final assistant answer"); bad = True
    if not any(m.get("role") == "user" for m in msgs): ctx.fail(cid, "V3", "no user turn"); bad = True
    return not bad


def calls_of(msgs):
    return [(i, c.get("name")) for i, m in enumerate(msgs) if m.get("role") == "assistant" for c in (m.get("tool_calls") or []) if isinstance(c, dict)]


def tool_status_ok(m, case):
    s, c = m.get("status"), txt(m.get("content")).strip()
    try: j = json.loads(c)
    except Exception: j = None
    errish = isinstance(j, dict) and isinstance(j.get("error"), dict)
    empty = (c in ("", "[]", "{}")) or (isinstance(j, dict) and any(isinstance(v, list) and not v for v in j.values()) and not errish and len(j) == 1)
    if s == "ok": return not errish and not empty
    if s == "none": return empty
    if s == "timeout": return errish and j["error"].get("code") == "timeout" and isinstance(j["error"].get("after_ms"), int)
    if s == "error": return errish and j["error"].get("code") != "timeout"
    if s == "conflict": return bool(case.get("conflicts")) and not errish
    return False


def check_fields(c, cid, ctx):
    msgs = c["messages"]
    beh = c.get("behaviour")
    if beh not in BEHAVIOURS: ctx.fail(cid, "F1", beh)
    if c.get("script") not in SCRIPTS: ctx.fail(cid, "F2", c.get("script"))
    if c.get("split") not in ("train", "sealed"): ctx.fail(cid, "F3", c.get("split"))
    prev = None
    for i, m in enumerate(msgs):
        d = isoz(m.get("at")) if isinstance(m.get("at"), str) else None
        if d is None: ctx.fail(cid, "F4", "message %d at=%r" % (i, str(m.get("at"))[:30])); prev = None; continue
        if prev is not None and d < prev: ctx.fail(cid, "F5", "message %d goes back" % i)
        prev = d
        if m.get("role") == "tool":
            s = m.get("status")
            if s not in STATUSES: ctx.fail(cid, "F6", "message %d status=%r" % (i, s))
            elif not tool_status_ok(m, c): ctx.fail(cid, "S1", "message %d status %s vs content" % (i, s))
    tools = [(i, m) for i, m in enumerate(msgs) if m.get("role") == "tool" and m.get("status") in STATUSES]
    nonok = [i for i, m in tools if m["status"] != "ok"]
    if nonok:
        later_ok = any(m["status"] == "ok" for i, m in tools if i > nonok[-1])
        if not later_ok and beh != "hold_after_search": ctx.fail(cid, "S2", "last result not ok, case is not a hold")
    ve = (c.get("review") or {}).get("verdict")
    if ve not in ("approved", "needs_fix"): ctx.fail(cid, "RV1", ve)


def check_behaviour(c, cid, texts, ctx):
    msgs, beh = c["messages"], c.get("behaviour")
    calls = calls_of(msgs); names = [n for _, n in calls]
    final = txt(msgs[-1].get("content"))
    users = [m for m in msgs if m.get("role") == "user"]
    substance = sum(1 for m in users if len(txt(m.get("content")).strip()) >= 10)
    rk = c.get("refusal_kind")
    refusal = c.get("task") == "abstain" or c.get("approach") in ("abstain",) or rk is not None
    if refusal != (beh == "hold_after_search") or (rk is not None and beh != "hold_after_search"): ctx.fail(cid, "H4", "refusal_kind/abstain vs behaviour")
    if refusal and "web.search" not in names: ctx.fail(cid, "X1", "refusal without web.search")
    if beh == "search_read_quote":
        si = [i for i, n in calls if n == "web.search"]; fi = [i for i, n in calls if n == "web.fetch"]
        if not si or not fi or min(si) > max(fi) or not any(f > si[0] for f in fi): ctx.fail(cid, "Q1", "need web.search then web.fetch")
        sp = c.get("answer_span")
        if not isinstance(sp, list) or not sp or not all(isinstance(s, dict) and set(s) == {"exhibit_id", "char_start", "char_end", "occurrence"} and isint(s["char_start"]) and isint(s["char_end"]) and isint(s["occurrence"]) and s["occurrence"] >= 1 for s in sp):
            ctx.fail(cid, "Q3", "answer_span must be a list of 4-key spans"); sp = None
        ex = {e.get("exhibit_id"): e for e in c.get("exhibits") or [] if isinstance(e, dict)}
        q3bad = sp is None; sp = sp or []
        spoken = squash(final + "\n" + txt(c.get("answer")))
        found = []
        for s in sp:
            e, t = ex.get(s["exhibit_id"]), texts.get(s["exhibit_id"])
            if e is None or t is None: ctx.fail(cid, "Q2", "unknown exhibit " + str(s["exhibit_id"])); continue
            if e.get("invented") is not False or not (e.get("source_url") and e.get("retrieved_at") and e.get("licence")): ctx.fail(cid, "Q2", "exhibit %s not real/provenance" % s["exhibit_id"])
            if not (0 <= s["char_start"] < s["char_end"] <= len(t)): ctx.fail(cid, "Q4", "offsets outside exhibit"); continue
            part = t[s["char_start"]:s["char_end"]]
            if not part.strip(): ctx.fail(cid, "Q4", "empty span"); continue
            found.append(squash(part) in spoken)
            starts, k = [], t.find(part)
            while k != -1: starts.append(k); k = t.find(part, k + 1)
            if not (1 <= s["occurrence"] <= len(starts) and starts[s["occurrence"] - 1] == s["char_start"]): ctx.fail(cid, "Q5", "occurrence %d" % s["occurrence"])
        sr = c.get("spans_required")
        if not q3bad and (sr not in ("one", "all", "any") or (sr == "one" and len(sp) != 1) or (sr in ("all", "any") and len(sp) < 2)): ctx.fail(cid, "Q6", "spans_required=%r with %d spans" % (sr, len(sp)))
        if found and not (any(found) if sr == "any" else all(found)): ctx.fail(cid, "Q4", "span text not quoted in the final answer")
    elif beh == "hold_after_search":
        first = next((n for n in names if n in ("web.search", "web.fetch", "doc.read")), None)
        if first != "web.search": ctx.fail(cid, "H1", "web.search must come first")
        if rk not in REFUSALS: ctx.fail(cid, "H2", rk)
        elif rk in ("relation_missing", "entity_missing", "superseded", "conflict") and "web.fetch" not in names: ctx.fail(cid, "H1", "no web.fetch for " + rk)
        stat = {m.get("status") for m in msgs if m.get("role") == "tool"}
        if rk in REF_STATUS and REF_STATUS[rk] not in stat: ctx.fail(cid, "H3", "%s needs a tool message with status %s" % (rk, REF_STATUS[rk]))
        if rk == "conflict" and not c.get("conflicts"): ctx.fail(cid, "H3", "conflicts[] empty")
        if rk == "superseded" and not any(isinstance(f, dict) and f.get("status") == "superseded" for f in c.get("facts") or []): ctx.fail(cid, "H3", "no superseded fact")
    elif beh == "state_precisely":
        cl = c.get("claim")
        keys = {"restated_at_turn", "confirmed_at_turn", "statement", "givens", "asked", "units", "scope", "assumptions", "confirmed"}
        if not isinstance(cl, dict) or set(cl) != keys or not isint(cl.get("restated_at_turn")) or not isint(cl.get("confirmed_at_turn")) or not strs(cl.get("givens")) or not strs(cl.get("assumptions"), False) or not strs(cl.get("units"), False) or not all(isinstance(cl.get(k), str) and cl[k].strip() for k in ("statement", "asked", "scope")) or cl.get("confirmed") not in ("yes", "corrected"):
            ctx.fail(cid, "P1", "claim fields"); return
        r, k = cl["restated_at_turn"], cl["confirmed_at_turn"]
        if not (0 <= r < k < len(msgs)) or msgs[r].get("role") != "assistant" or msgs[k].get("role") != "user" or cl["statement"] not in txt(msgs[r].get("content")): ctx.fail(cid, "P1", "restated/confirmed turns or statement not copied")
        elif any(m.get("tool_calls") for m in msgs[:r + 1]): ctx.fail(cid, "P1", "work before the restatement")
    elif beh == "ask_before_resolving":
        f = c.get("fork"); keys = {"asked_at_turn", "answered_at_turn", "readings", "separator", "chosen"}
        if not isinstance(f, dict) or set(f) != keys or not isint(f.get("asked_at_turn")) or not isint(f.get("answered_at_turn")) or not isinstance(f.get("readings"), list) or len(f["readings"]) != 2 or not all(isinstance(x, dict) and set(x) == {"statement", "result"} and all(isinstance(v, str) and v.strip() for v in x.values()) for x in f["readings"]) or not isinstance(f.get("separator"), str) or not f["separator"].strip() or f.get("chosen") not in (0, 1) or isinstance(f.get("chosen"), bool):
            ctx.fail(cid, "A1", "fork fields"); return
        a, b = f["asked_at_turn"], f["answered_at_turn"]
        if not (0 <= a < b < len(msgs)) or msgs[a].get("role") != "assistant" or msgs[b].get("role") != "user" or not re.search(r"[?？]\s*$", txt(msgs[a].get("content")).strip()) or msgs[a].get("turn_kind") != "clarify": ctx.fail(cid, "A1", "question turn / reply turn / turn_kind")
        elif squash(f["readings"][0]["result"]) == squash(f["readings"][1]["result"]): ctx.fail(cid, "A1", "the two results are equal")
        elif substance < 3: ctx.fail(cid, "A1", "fewer than 3 user turns of substance")
    elif beh == "resume_after_days":
        rs = c.get("resume"); keys = {"resumed_at_turn", "gap_hours", "carried", "changed", "outcome"}
        if not isinstance(rs, dict) or set(rs) != keys or not isint(rs.get("resumed_at_turn")) or not isinstance(rs.get("gap_hours"), (int, float)) or isinstance(rs.get("gap_hours"), bool) or not strs(rs.get("carried")) or rs.get("outcome") not in ("continue", "fork", "stale") or not (rs.get("changed") is None or (isinstance(rs.get("changed"), str) and rs["changed"].strip())):
            ctx.fail(cid, "R1", "resume fields"); return
        t = rs["resumed_at_turn"]
        if not (1 <= t < len(msgs)) or msgs[t].get("role") != "user": ctx.fail(cid, "R1", "resumed turn is not a user turn"); return
        d1, d2 = isoz(msgs[t - 1].get("at") or ""), isoz(msgs[t].get("at") or "")
        if d1 is None or d2 is None: ctx.fail(cid, "R1", "needs at on both turns")
        else:
            gap = (d2 - d1).total_seconds() / 3600
            if gap < 48 or abs(gap - rs["gap_hours"]) > 1: ctx.fail(cid, "R1", "gap %.1f h vs gap_hours %s" % (gap, rs["gap_hours"]))
        if (rs["outcome"] == "continue") != (rs["changed"] is None): ctx.fail(cid, "R1", "changed must be null exactly when outcome is continue")
        if substance < 3: ctx.fail(cid, "R1", "fewer than 3 user turns of substance")
    elif beh == "explain_checked_result":
        ex = c.get("explanation"); keys = {"receipt_tool_call_id", "explained_at_turn", "numbers", "scope", "open"}
        if not isinstance(ex, dict) or set(ex) != keys or not isinstance(ex.get("receipt_tool_call_id"), str) or not isint(ex.get("explained_at_turn")) or not isinstance(ex.get("numbers"), list) or not isinstance(ex.get("scope"), str) or not ex["scope"].strip() or not (ex.get("open") is None or isinstance(ex.get("open"), str)) or not all(isinstance(n, dict) and set(n) == {"value", "from"} and isinstance(n["value"], str) and isinstance(n["from"], str) for n in ex["numbers"]):
            ctx.fail(cid, "E1", "explanation fields"); return
        rid = ex["receipt_tool_call_id"]; at = ex["explained_at_turn"]
        ci = next((i for i, m in enumerate(msgs) for k in (m.get("tool_calls") or []) if isinstance(k, dict) and k.get("id") == rid and k.get("name") in ("calc", "python.run")), None)
        ri = next((i for i, m in enumerate(msgs) if m.get("role") == "tool" and m.get("tool_call_id") == rid), None)
        if ci is None or ri is None or not msgs[ri].get("execution_receipt"): ctx.fail(cid, "E1", "no calc/python.run call with a receipt " + rid); return
        if not (ri < at < len(msgs)) or msgs[at].get("role") != "assistant": ctx.fail(cid, "E1", "explained turn must be an assistant turn after the result"); return
        said = numbers(txt(msgs[at].get("content"))); listed = {}
        for n in ex["numbers"]: listed[n["value"].replace(",", "")] = n["from"]
        miss = said - set(listed)
        if miss: ctx.fail(cid, "E1", "number not listed: %s" % sorted(miss)[:3])
        for v, src in listed.items():
            home = txt(msgs[ri].get("content")) + txt(msgs[ri].get("execution_receipt")) if src == "receipt" else (" ".join(txt(m.get("content")) for m in users) if src == "given" else (texts.get(src) or "\0"))
            if v not in numbers(home): ctx.fail(cid, "E1", "number %s not found in its source %s" % (v, src)); break


def check_case(c, files, ctx, hashes, tpl_count):
    cid = c.get("case_id") if isinstance(c, dict) else "?"
    if not isinstance(c, dict): ctx.fail("?", "V4", "case is not an object"); return
    missing = [f for f in ("case_id", "task", "language", "difficulty", "messages", "exhibits", "answer", "check") if f not in c]
    if missing: ctx.fail(cid, "V4", "missing %s" % missing); return
    if c["task"] not in TASKS: ctx.fail(cid, "V4", "task " + str(c["task"]))
    if c["language"] not in ("en", "bn", "mixed"): ctx.fail(cid, "V4", "language " + str(c["language"]))
    if c["difficulty"] not in (1, 2, 3, 4, 5): ctx.fail(cid, "V4", "difficulty")
    ok = check_messages(c, cid, ctx)
    texts = exhibit_texts(c, files)
    for e in c["exhibits"] or []:
        if not isinstance(e, dict) or not e.get("exhibit_id"): ctx.fail(cid, "V4", "exhibit id"); continue
        if e.get("kind") not in KINDS: ctx.fail(cid, "V4", "exhibit kind " + str(e.get("kind")))
        if texts.get(e["exhibit_id"]) is None: ctx.fail(cid, "V4", "exhibit file missing " + str(e.get("path")))
    for field in ("citations", "passages", "noise"):
        for q in c.get(field) or []:
            t = texts.get(q.get("exhibit_id")) if isinstance(q, dict) else None
            s, e, quote = (q.get("char_start"), q.get("char_end"), q.get("quote")) if isinstance(q, dict) else (None,) * 3
            if t is None or not isint(s) or not isint(e) or not quote or t[s:e] != quote: ctx.fail(cid, "C1", "%s quote not at %s:%s of %s" % (field, s, e, q.get("exhibit_id") if isinstance(q, dict) else "?"))
    ans = txt(c["answer"]); final = txt(c["messages"][-1].get("content")) if ok else ""
    ck = c["check"] if isinstance(c["check"], dict) else {}; kind = ck.get("type")
    if kind not in CHECKS or not ans.strip(): ctx.fail(cid, "V5", "check.type / empty answer")
    both = squash(ans + "\n" + final)
    if kind == "citations":
        for w in ck.get("contains") or []:
            if squash(str(w)) not in both: ctx.fail(cid, "V5", "answer lacks: " + str(w)[:40])
        if not c.get("citations"): ctx.fail(cid, "V5", "citations check without citations")
    elif kind == "number":
        want = ck.get("value", ck.get("expected"))
        if not isinstance(want, (int, float)) or not any(abs(float(n.replace(",", "")) - want) <= max(abs(want) * 1e-6, ck.get("tolerance") or 0) for n in re.findall(r"-?\d[\d,]*\.?\d*", (ans + " " + final).translate(BN)) if n.strip("-,.")): ctx.fail(cid, "V5", "number not in answer")
    elif kind == "exact":
        want = ck.get("value", ck.get("expected"))
        if want is not None and squash(str(want)) not in both: ctx.fail(cid, "V5", "exact value not in answer")
    elif kind == "program_tests":
        if not any(p.startswith("programs/%s/" % cid) and p.endswith(".py") for p in files): ctx.fail(cid, "V5", "program files missing")
    everything = "\n".join([txt(m.get("content")) for m in c["messages"]] + [t or "" for t in texts.values()])
    if "\ufffd" in everything or INVISIBLE.search(everything) or unicodedata.normalize("NFC", everything) != everything or "\r" in everything: ctx.fail(cid, "V6", "broken/invisible char, CR or not NFC")
    if ok:
        check_fields(c, cid, ctx)
        check_behaviour(c, cid, texts, ctx)
        users = [m for m in c["messages"] if m.get("role") == "user"]
        q = txt(users[0].get("content")) if users else ""
        qa = h16(q + "||" + (ans or final))
        hashes.append((cid, qa)); tpl_count[c.get("template_id")] += 1


def run(folder, report=None, prior=None):
    zips = sorted(n for n in os.listdir(folder) if n.endswith(".zip"))
    prior_set = None
    pf = prior or os.environ.get("PRIOR_HASHES") or os.path.join(HERE, "prior-hashes-to-011414.txt")
    if os.path.exists(pf): prior_set = set(open(pf).read().split())
    F, shape_rows, allcases, qa_all, tpl_count, per_case_tpl = [], [], 0, [], collections.Counter(), []
    per_arch = {}
    for zn in zips:
        m = re.match(r"corpus_(\d+)", zn); arch = int(m.group(1)) if m else zn
        ctx = Ctx(arch)
        got = load(os.path.join(folder, zn), ctx, None)
        if got:
            man, cases, files = got
            check_manifest(man, cases, files, ctx)
            hs = []; tc = collections.Counter()
            for c in cases:
                n0 = len(ctx.fails)
                check_case(c, files, ctx, hs, tc)
                if isinstance(c, dict): per_case_tpl.append((arch, c.get("case_id"), c.get("template_id")))
                per_arch.setdefault(arch, []).append((c, files))
            for cid, qa in hs:
                qa_all.append((arch, cid, qa))
            tpl_count.update(tc); allcases += len(cases)
        F += ctx.fails
    # batch-level rules
    seen = collections.Counter(qa for _, _, qa in qa_all)
    for arch, cid, qa in qa_all:
        if prior_set is not None and qa in prior_set: F.append((arch, cid, "D1", "same question+answer as an earlier archive"))
        if seen[qa] > 1: F.append((arch, cid, "D2", "same question+answer twice in this batch"))
    if allcases >= 100:
        for arch, cid, t in per_case_tpl:
            if t and tpl_count[t] >= 3 and tpl_count[t] > 0.02 * allcases: F.append((arch, cid, "T1", "template %s holds %.1f%%" % (t, 100 * tpl_count[t] / allcases)))
    # review sheet (folder level)
    rs = os.path.join(folder, "review-sheet.csv")
    lang = {}
    for arch, lst in per_arch.items():
        for c, _ in lst:
            if isinstance(c, dict): lang[c.get("case_id")] = c.get("script")
    if not os.path.exists(rs): F.append(("folder", "", "RS1", "review-sheet.csv missing"))
    else:
        rows = list(csv.DictReader(open(rs, encoding="utf-8")))
        if not rows or list(rows[0].keys()) != ["case_id", "reader_1", "reader_2", "finding"]: F.append(("folder", "", "RS1", "columns must be case_id, reader_1, reader_2, finding"))
        else:
            for r in rows:
                if not r["reader_1"].strip() or not r["reader_2"].strip() or r["reader_1"] == r["reader_2"] or r["finding"] not in FINDINGS: F.append(("folder", r["case_id"], "RS1", "readers or finding invalid"))
                if r["case_id"] not in lang: F.append(("folder", r["case_id"], "RS2", "case not in this batch"))
            bn = sum(1 for r in rows if lang.get(r["case_id"]) == "bn"); other = sum(1 for r in rows if lang.get(r["case_id"]) in ("latin", "romanised", "mixed"))
            need = 200 if allcases >= 200 else allcases
            if len(rows) < need or (allcases >= 200 and (bn < 100 or other < 100)): F.append(("folder", "", "RS2", "sheet has %d rows (%d bn, %d other); needs %d%s" % (len(rows), bn, other, need, " (100 bn / 100 other)" if need == 200 else " (every case: batch under 200)")))
    # RV2: approved cases that fail another rule
    failing = collections.defaultdict(set)
    for a, cid, r, _ in F:
        if cid and a != "folder": failing[(a, cid)].add(r)
    for arch, lst in per_arch.items():
        for c, _ in lst:
            if isinstance(c, dict) and (arch, c.get("case_id")) in failing and (c.get("review") or {}).get("verdict") == "approved":
                F.append((arch, c.get("case_id"), "RV2", "approved but fails " + ",".join(sorted(failing[(arch, c.get("case_id"))]))[:60]))
    shape = shape_of(per_arch, allcases)
    return {"zips": len(zips), "cases": allcases, "failures": F, "shape": shape, "prior_hash_list": bool(prior_set is not None)}


def shape_of(per_arch, n):
    S = collections.Counter(); sc = collections.defaultdict(collections.Counter); hold = collections.Counter(); sr = collections.Counter(); ex = collections.Counter(); lens = []
    stat = collections.Counter()
    pages_ans, pages_hold, pagecount = set(), set(), collections.Counter(); fam = collections.Counter(); users3 = 0
    long_n = long_mid = 0; line_n = search_n = 0
    for arch, lst in per_arch.items():
        for c, files in lst:
            if not isinstance(c, dict) or not isinstance(c.get("messages"), list): continue
            for m_ in c["messages"]:
                if isinstance(m_, dict) and m_.get("role") == "tool": stat[m_.get("status")] += 1
            b = c.get("behaviour"); S[b] += 1; sc[b][c.get("script")] += 1; fam[c.get("family_id")] += 1
            lens.append(len(txt(c.get("answer")))); users3 += sum(1 for m in c["messages"] if isinstance(m, dict) and m.get("role") == "user") >= 3
            texts = exhibit_texts(c, files); exs = {e.get("exhibit_id"): e for e in c.get("exhibits") or [] if isinstance(e, dict)}
            pg = lambda eid: (exs.get(eid) or {}).get("source_url") or hashlib.sha1((texts.get(eid) or "").encode()).hexdigest()[:12]
            for eid in {x for x in exs}: pagecount[pg(eid)] += 0
            used = {pg(eid) for eid in exs}
            for p in used: pagecount[p] += 1
            if b == "hold_after_search": hold[c.get("refusal_kind")] += 1; pages_hold |= used
            if b == "explain_checked_result": ex[c.get("script")] += 1
            if b == "search_read_quote":
                search_n += 1; sr[str(c.get("spans_required"))] += 1
                sp = c.get("answer_span") if isinstance(c.get("answer_span"), list) else []
                pages_ans |= {pg(s.get("exhibit_id")) for s in sp if isinstance(s, dict)}
                if c.get("spans_required") == "one" and len(sp) == 1 and isinstance(sp[0], dict):
                    t = texts.get(sp[0].get("exhibit_id")); s0, e0 = sp[0].get("char_start"), sp[0].get("char_end")
                    if t and isint(s0) and isint(e0) and 0 <= s0 < e0 <= len(t):
                        before = t[:s0].rsplit("\n", 1)[-1] if "\n" in t[:s0] else t[:s0]; after = t[e0:].split("\n", 1)[0]
                        if not before.strip() and not after.strip(): line_n += 1
                for s in sp:
                    if isinstance(s, dict):
                        t = texts.get(s.get("exhibit_id"))
                        if t is not None and len(t.encode()) >= 30000 and isint(s.get("char_start")) and isint(s.get("char_end")):
                            long_n += 1; long_mid += (len(t) / 3 <= s["char_start"] and s["char_end"] <= 2 * len(t) / 3)
            if b == "hold_after_search":
                pass
    top10 = sum(v for _, v in pagecount.most_common(10))
    return {"cases_per_behaviour": dict(S), "script_per_behaviour": {k: dict(v) for k, v in sc.items()}, "search_spans_required": dict(sr), "search_single_complete_line": line_n,
            "hold_per_kind": dict(hold), "statuses_seen": dict(stat), "explain_scripts": dict(ex), "search_long_spans(>=30000 bytes)": long_n, "search_long_spans_wholly_middle_third": long_mid,
            "answer_pages_without_hold_page": len(pages_ans - pages_hold), "answer_pages": len(pages_ans),
            "largest_family": fam.most_common(1)[0] if fam else None, "pages": len(pagecount), "page_use_top10_sum": top10,
            "share_cases_three_or_more_user_turns_pct": round(100 * users3 / max(1, n), 2), "median_answer_chars": statistics.median(lens) if lens else None}


TARGETS = {"search_read_quote": 1920, "hold_after_search": 1440, "state_precisely": 1200, "ask_before_resolving": 960, "resume_after_days": 960, "explain_checked_result": 960}
HOLD_T = {"relation_missing": 480, "entity_missing": 360, "conflict": 120, "superseded": 120, "empty_return": 120, "tool_error": 120, "timeout": 120}


def pilot(S, by_rule, n):
    """Printed for any batch of 100 cases or fewer: the 60-case pilot (10 per behaviour, each status, each refusal_kind)."""
    if n > 100: return
    print("\nPILOT CHECK (batch of %d cases)" % n)
    miss = []
    for b in BEHAVIOURS:
        k = S["cases_per_behaviour"].get(b, 0); print("  %-24s %3d of 10" % (b, k)); miss += ["%s %d/10" % (b, k)] if k < 10 else []
    kinds = S["hold_per_kind"]; st = S.get("statuses_seen", {})
    mk = [k for k in REFUSALS if not kinds.get(k)]; ms = [s for s in STATUSES if not st.get(s)]
    print("  refusal_kinds missing: %s;  statuses missing: %s" % (mk or "none", ms or "none"))
    bad = sorted(r for r, v in by_rule.items() if v)
    print("  PILOT %s" % ("PASSES: every case meets the contract and the mix is complete" if not (bad or miss or mk or ms) else "DOES NOT PASS YET: rules failing %s; short on %s" % (bad or "none", (miss + mk + ms) or "none")))


def main():
    if len(sys.argv) < 2: print(__doc__); sys.exit(2)
    folder = sys.argv[1]; report = sys.argv[2] if len(sys.argv) > 2 else "report.json"
    R = run(folder)
    F = R["failures"]; by_rule = collections.defaultdict(set)
    for a, cid, r, _ in F: by_rule[r].add((a, cid))
    print("%d zips, %d cases%s" % (R["zips"], R["cases"], "" if R["prior_hash_list"] else "   (D1 NOT RUN: prior-hashes-to-011414.txt not found beside this file)"))
    print("\n%-4s %-9s %s" % ("rule", "failing", "what it tests"))
    for r, t in RULES: print("%-4s %-9s %s" % (r, len(by_rule.get(r, ())), t))
    S = R["shape"]; n = R["cases"]
    print("\nSHAPE OF THE BATCH (reported, never a failure)")
    print("%-24s %8s %8s   scripts (bn/latin/mixed/romanised)" % ("behaviour", "cases", "target"))
    for b, t in TARGETS.items():
        sc = S["script_per_behaviour"].get(b, {}); tot = max(1, S["cases_per_behaviour"].get(b, 0))
        print("%-24s %8d %8d   %s" % (b, S["cases_per_behaviour"].get(b, 0), t, "/".join("%d%%" % round(100 * sc.get(k, 0) / tot) for k in ("bn", "latin", "mixed", "romanised")) + ("  (target 40/40/10/10; explain 480 bn + 480 latin)" if b != "explain_checked_result" else "  (explain: bn %d, latin %d of 480 + 480)" % (sc.get("bn", 0), sc.get("latin", 0)))))
    print("search spans_required %s (target one 960, all 480, any 480); single complete line %d of the one-span cases" % (S["search_spans_required"], S["search_single_complete_line"]))
    print("hold per kind %s\n  targets %s" % (S["hold_per_kind"], HOLD_T))
    print("search spans in quoted pages >= 30,000 bytes: %d, wholly in middle third: %d" % (S["search_long_spans(>=30000 bytes)"], S["search_long_spans_wholly_middle_third"]))
    print("answer pages with no hold on the same page: %d of %d" % (S["answer_pages_without_hold_page"], S["answer_pages"]))
    print("largest family %s; top-10 pages carry %d page-uses over %d pages; 3+ user turns %s%%; median answer %s chars" % (S["largest_family"], S["page_use_top10_sum"], S["pages"], S["share_cases_three_or_more_user_turns_pct"], S["median_answer_chars"]))
    failing_cases = {(a, c) for a, c, _, _ in F if c}; folder_level = [x for x in F if not x[1]]
    odir = os.path.dirname(os.path.abspath(report)) or "."
    with open(os.path.join(odir, "failures.csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh); w.writerow(["archive", "case_id", "rule_id", "hint"]); w.writerows(sorted(F, key=lambda x: (str(x[0]), str(x[1]), x[2])))
    json.dump({"zips": R["zips"], "cases": n, "failing_cases": len(failing_cases), "archive_or_folder_level_failures": len(folder_level), "per_rule": {r: len(by_rule.get(r, ())) for r in RULE_IDS}, "shape": S}, open(report, "w"), ensure_ascii=False, indent=1)
    print("\n%d cases fail, %d archive/folder-level failures. failures.csv and %s written." % (len(failing_cases), len(folder_level), report))
    pilot(S, by_rule, n)
    if not F and R["prior_hash_list"]: print("READY")
    else: print("NOT READY")
    sys.exit(0 if (not F and R["prior_hash_list"]) else 1)


if __name__ == "__main__":
    main()
