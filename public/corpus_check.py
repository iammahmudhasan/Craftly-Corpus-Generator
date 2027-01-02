"""Builds and checks one corpus.zip (r12.5-intake/1). Python 3.9+, standard library only, no network.

  python3 corpus_check.py finish work/ corpus.zip   fill in what can be computed, write the ZIP, check it
  python3 corpus_check.py corpus.zip                check a finished ZIP

Both leave the result in the ZIP (manifest.json, "checker"), so that Craftly Workspace sees that it was checked.

It lists every problem it finds, not only the first. Hand the ZIP over only when it prints PASS.
A case without a review gets one that says this program checked it; a person reviews later, in Craftly Workspace.
BETTER lines are advice on quality; they do not stop an upload.
"""
import datetime as dt, hashlib, io, json, os, re, subprocess, sys, unicodedata, zipfile, zlib
from fractions import Fraction

BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}")
META_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}")
TEAM_TOOL = re.compile(r"(?i)\s*(developed\s+by\s+craftly|craftly['\u2019]?s?\s+development\s+team)")
TEAM_TOOL_TEXT = "tools_used names the team; name the model or program that wrote the work, or \"human\" (the team belongs in authors)"
DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
AT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})")
HIDDEN = re.compile("[\ufeff\u00ad\u200b\u2060\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]")
# behaviour: (tasks, skill of the first task, approaches, record)
SHAPE = {
    "search_read_quote": (("research.web",), ("fetch_and_cite",), "answer_span"),
    "hold_after_search": (("abstain",), ("abstain",), "refusal_kind"),
    "state_precisely": (("reasoning.math", "tools.chain", "documents.read", "output.structured"), ("python.compute",), "claim"),
    "ask_before_resolving": (("conversation.multiturn",), ("clarify_first",), "fork"),
    "resume_after_days": (("conversation.multiturn",), ("python.compute", "direct_answer"), "resume"),
    "explain_checked_result": (("reasoning.math", "tools.chain", "documents.read", "output.structured"), ("python.compute",), "explanation"),
}
SKILL = {"research.web": "research", "abstain": "abstain", "reasoning.math": "math_python", "tools.chain": "tools_chain",
         "documents.read": "math_python", "output.structured": "structured_output", "conversation.multiturn": "multiturn"}
KIND_STATUS = {"conflict": "conflict", "empty_return": "none", "tool_error": "error", "timeout": "timeout",
               "relation_missing": None, "entity_missing": None, "superseded": None}
AUTO_CHECK = "craftly-auto-check"  # says honestly that a program looked at the case and no person has yet
KEYS = {"claim": "restated_at_turn confirmed_at_turn statement givens asked units scope assumptions confirmed",
        "fork": "asked_at_turn answered_at_turn readings separator chosen",
        "resume": "resumed_at_turn gap_hours carried changed outcome",
        "explanation": "receipt_tool_call_id explained_at_turn numbers scope open"}
STD_MODULES = set("""__future__ abc array base64 binascii bisect calendar cmath collections contextlib copy csv dataclasses
datetime decimal difflib doctest enum fractions functools graphlib hashlib heapq hmac io itertools json math numbers operator
pprint random re reprlib statistics string struct sys textwrap time typing unicodedata unittest uuid zoneinfo""".split())
FORBIDDEN = re.compile(r"\b(?:exec|eval|compile|__import__|breakpoint|open)\s*\(|\bos\.\w+|\bsubprocess\b|\bsocket\b|\bsystem\s*\(|\bshutil\b|\bpathlib\b")
NUM = re.compile(r"(?<![A-Za-z0-9_.])[0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]+)?(?![A-Za-z0-9_])")
NOT_PROSE = re.compile(r"```[\s\S]*?```|`[^`]*`|\[[A-Za-z0-9][A-Za-z0-9._-]{0,63}\]|https?://\S+")
ORDINAL = re.compile(r"(?:^|\n)\s*(?:[-*•]\s*)?(?:#{1,3}\s*)?(?:\*{1,2})?(?:(?:Step|ধাপ|Slide|স্লাইড)\s*[-#:]?\s*[0-9]{1,3}|[0-9]{1,3}[.):])(?=\s|\*)", re.I)
GROUPED = re.compile(r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]+)?")
CLARIFY = re.compile(r"\b(?:or|which)\b|নাকি|অথবা|জানালে|জানাবেন|জানান|বলবেন|বলুন", re.I)
OPTIONS = re.compile(r"\b(?:options|choices|choose one|which of the following)\b|বিকল্প(?:গুলো|সমূহ)?\s*[:ঃ]|নিচের কোনটি", re.I)
CORRECTION = re.compile(r"\b(?:actually|wait|correction|instead)\b|আসলে|সংশোধন|ভুল\s*বলেছি|বদলে|পরিবর্তে", re.I)
EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")
ROLE = re.compile(r"(?:ietf|python|w3c|public)-[a-z0-9-]+@(?:[a-z0-9-]+\.)+org|(?:info|contact|support|help|admin|webmaster|abuse|no-?reply|press|media|office|editors?|iesg|iab|iana|ietf|chairs?|feedback|legal|privacy|security|sales|library|[a-z0-9.]+-(?:chairs|ads|request|editors?|announce|discuss|owner))@.*", re.I)
SAFE_DOMAIN = re.compile(r"(?:.+\.)?(?:example\.(?:com|org|net)|example|test|invalid|localhost|test\.local|ietf\.org|irtf\.org|iana\.org|rfc-editor\.org)", re.I)

sha = lambda b: hashlib.sha256(b.encode("utf-8") if isinstance(b, str) else b).hexdigest()
is_int = lambda v: isinstance(v, int) and not isinstance(v, bool)
filled = lambda v: isinstance(v, str) and bool(v.strip())
rows = lambda v: [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []
texts = lambda v, least=0: isinstance(v, list) and len(v) >= least and all(filled(x) for x in v)
squash = lambda s: re.sub(r"\s+", " ", re.sub("[`*]", "", s).translate(BN).translate(str.maketrans("“”‘’", "\"\"''"))).strip().lower()
url_key = lambda u: str(u or "").strip().rstrip("/").lower()


def when(v):
    try:
        return dt.datetime.fromisoformat(v.replace("Z", "+00:00")) if isinstance(v, str) and AT.fullmatch(v) else None
    except ValueError:
        return None


def plain(tok):
    t = tok.replace(",", "")
    t = re.sub(r"^0+(?=[0-9])", "", t)
    return t.rstrip("0").rstrip(".") if "." in t else t


def numbers_seen(text):
    t, out = unicodedata.normalize("NFC", text).translate(BN), set()
    for m in NUM.findall(t):
        out.add(plain(m))
        out.update(plain(p) for p in m.split(",") if p)
    out.update(plain(m) for m in re.findall(r"(?<![A-Za-z0-9_.,])([0-9]{1,3})(?:st|nd|rd|th)\b", t, re.I))
    return out


def numbers_stated(text):
    t = ORDINAL.sub(" ", NOT_PROSE.sub(" ", unicodedata.normalize("NFC", text).translate(BN)))
    out = []
    for m in NUM.findall(t):
        for p in [m] if "," not in m or GROUPED.fullmatch(m) else m.split(","):
            if p and ("." in plain(p) or len(plain(p)) > 1):
                out.append(plain(p))
    return out


def rounds_to(stated, shown):
    a = len(stated.split(".")[1]) if "." in stated else 0
    b = len(shown.split(".")[1]) if "." in shown else 0
    return b > a and abs(float(shown) - float(stated)) <= 0.5 * 10 ** -a + 1e-12


def half_even(x, places):
    return Fraction(round(x * 10 ** places), 10 ** places)


def calc(expression):
    """The exact value of a calc expression, or ValueError."""
    s = expression.translate(BN).strip()
    if not s or len(s) > 400 or "**" in s or "//" in s or not re.fullmatch(r"(?:[0-9\s+\-*/%().,]|round(?=\s*\())*", s):
        raise ValueError("calc takes digits, + - * / % ( ) , and round(x, n) only")
    code = re.sub(r"[0-9]+(?:\.[0-9]+)?", lambda m: f"N('{m.group(0)}')", s)
    try:
        v = eval(code, {"__builtins__": {}}, {"N": Fraction, "round": lambda x, n=0: half_even(x, int(n))})
    except Exception as e:
        raise ValueError(f"calc cannot work out {expression!r} ({e})")
    if isinstance(v, tuple):
        raise ValueError(f"calc takes one expression; write numbers without commas: {expression!r}")
    return v


def calc_text(v):
    """How calc prints an exact value: the full decimal, or 6 places (half to even) when it never ends."""
    d, k = v.denominator, 0
    while d % 10 == 0 or d % 2 == 0 or d % 5 == 0:
        d, k = (d // 10 if d % 10 == 0 else d // 2 if d % 2 == 0 else d // 5), k + 1
    k = k if d == 1 else 6
    n = half_even(v, k)
    whole, frac = divmod(abs(n.numerator) * 10 ** k // n.denominator, 10 ** k)
    out = f"{whole}.{str(frac).zfill(k)}" if k else str(whole)
    out = out.rstrip("0").rstrip(".") if d == 1 and "." in out else out
    return ("-" if n < 0 else "") + out


def pages(text, spec):
    m = re.fullmatch(r"([0-9]+)(?:\s*-\s*([0-9]+))?", str(spec if spec is not None else "").translate(BN).strip())
    marks = [(int(x.group(1)), x.start()) for x in re.finditer(r"^\[Page ([0-9]+)\]", text, re.M)]
    if not m:
        return None
    a, b = int(m.group(1)), int(m.group(2) or m.group(1))
    if not marks:
        return text if a == b == 1 else None
    at = dict(reversed(marks))
    if a > b or a not in at or b not in at:
        return None
    return text[at[a]:next((p for n, p in marks if p > at[b] and n != b), len(text))]


def run_python(code):
    p = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, timeout=10)
    return p.returncode, p.stdout.decode("utf-8", "replace").replace("\r\n", "\n")


def text_problem(t):
    if HIDDEN.search(t):
        return f"has a hidden character U+{ord(HIDDEN.search(t).group(0)):04X}; remove it"
    if re.search("(?<![\u0980-\u09ff\u2600-\u27bf\ufe0f\U0001f000-\U0001ffff])[\u200c\u200d]|[\u200c\u200d](?![\u0980-\u09ff\u2600-\u27bf\ufe0f\U0001f000-\U0001ffff])", t):
        return "has a ZWJ/ZWNJ outside a Bangla word; remove it"
    if "\r" in t:
        return "has CRLF line ends; use LF"
    if unicodedata.normalize("NFC", t) != t:
        return "is not in NFC form; save it through unicodedata.normalize('NFC', text)"


def page_problems(t):
    if text_problem(t):
        yield text_problem(t)
    for m in EMAIL.finditer(t):
        if not SAFE_DOMAIN.fullmatch(m.group(1)) and not ROLE.fullmatch(m.group(0)):
            yield f"holds an email address ({m.group(0)}); take it out"
            break
    if re.search(r"(?:\+?88)?01[3-9][0-9]{8}\b", t):
        yield "holds a phone number; take it out"
    long = [x.strip() for x in t.split("\n") if len(x.strip()) >= 80 and re.search("[A-Za-z\u0980-\u09ff]", x)]
    if any(long.count(x) >= 6 for x in set(long)):
        yield "repeats the same long line six times or more; keep one copy"
    flat = re.sub(r"\s+", " ", t)
    raw = b"".join(bytes([0x80 + ord(c) - 0x980]) if "\u0980" <= c <= "\u09ff" else c.encode() for c in flat)
    if len(t.encode()) >= 30000 and len(raw) / len(zlib.compress(raw)) >= 5:
        yield "compresses like filler; use the page's real text"


def query_problem(query, said):
    word = lambda s: re.findall(r"[^\W_]+(?:[\u0980-\u09ff]+[^\W_]*)*", unicodedata.normalize("NFC", s.lower()).translate(BN))
    mine = set(word(said))
    for w in word(query):
        if w not in mine and not any(min(len(w), len(u)) >= 3 and (w.startswith(u) or u.startswith(w)) for u in mine):
            return f"the search query uses a word the user did not write ({w!r})"


def check_case(c, files, library, bad):
    beh, task, msgs = c.get("behaviour"), c.get("task"), rows(c.get("messages"))
    if beh not in SHAPE:
        return bad(f"behaviour must be one of {', '.join(SHAPE)}")
    tasks, approaches, record = SHAPE[beh]
    hold = beh == "hold_after_search"
    for name, allowed in (("task", tasks), ("skill", (SKILL.get(task if task in tasks else tasks[0]),)), ("approach", approaches), ("script", ("bn", "latin", "romanised", "mixed")),
                          ("language", ("en", "bn", "mixed")), ("split", ("train", "sealed")), ("difficulty", (1, 2, 3, 4, 5))):
        if c.get(name) not in allowed or isinstance(c.get(name), bool):
            bad(f"{name} is {c.get(name)!r}; for {beh} it must be {' or '.join(map(repr, allowed))}")
    if len(str(c.get("approach_why") or "").strip()) < 12:
        bad("approach_why needs one plain sentence (12 characters or more)")
    for name in ("family_id", "template_id"):
        if not META_ID.fullmatch(str(c.get(name) or "")):
            bad(f"{name} is missing or has characters other than letters, digits . _ - : /")
    if not filled(c.get("rights_status")) or re.fullmatch(r"(?i)pending.*|unknown|tbd|todo|none|n/a", str(c.get("rights_status")).strip()):
        bad("rights_status must be filled")
    rev = c.get("review")
    if not isinstance(rev, dict) or not filled(rev.get("reviewer")) or not DAY.fullmatch(str(rev.get("date"))) or rev.get("verdict") != "approved":
        bad('review must be {"reviewer", "date": "YYYY-MM-DD", "verdict": "approved"}; leave the field out and "finish" writes it')
    if not rows(c.get("tools_used")) or any(not filled(t.get("name")) or not filled(t.get("purpose")) for t in rows(c.get("tools_used"))):
        bad('tools_used must be a list of {"name", "purpose"}')
    elif any(TEAM_TOOL.match(t["name"]) for t in rows(c.get("tools_used"))):
        bad(TEAM_TOOL_TEXT)
    for name in ("exhibits", "passages", "citations", "facts", "claims", "conflicts", "hypotheses", "noise", "obligations"):
        if not isinstance(c.get(name), list) or len(rows(c[name])) != len(c[name]):
            bad(f"{name} must be a list of objects ([] when empty)")
    for name in (r for _, _, r in SHAPE.values()):
        if name != record and name not in ("answer_span",) and c.get(name) is not None:
            bad(f"{name} belongs to another behaviour; leave it out")

    # exhibits
    ex, by_url, fvt, real = {}, {}, {}, set()
    turns = sum(m.get("role") == "user" for m in msgs)
    for e in rows(c.get("exhibits")):
        i, path = str(e.get("exhibit_id")), e.get("path") or library.get(e.get("doc_id"), {}).get("path")
        if not ID.fullmatch(i) or i in ex:
            bad(f"exhibit_id {i!r} is invalid or repeated")
        if e.get("kind") not in ("web_page", "document", "table", "log"):
            bad(f"exhibit {i}: kind {e.get('kind')!r} must be web_page, document, table or log")
        if e.get("doc_id") and e["doc_id"] not in library:
            bad(f"exhibit {i}: doc_id {e['doc_id']!r} is not in library/index.json")
        if path not in files or not str(path).startswith(("library/", f"exhibits/{c.get('case_id')}/")):
            bad(f"exhibit {i}: the file {path!r} is not in the ZIP")
        ex[i] = files.get(path, b"").decode("utf-8", "replace")
        lib = library.get(e.get("doc_id"), {})
        url = e.get("source_url") or lib.get("source_url")
        if e.get("invented") is not True and not (filled(url) and filled(e.get("retrieved_at") or lib.get("first_public_at")) and filled(e.get("licence") or lib.get("licence"))):
            bad(f"exhibit {i}: a real page needs source_url, retrieved_at and licence (a page you wrote needs invented: true)")
        if e.get("invented") is False and filled(url) and filled(e.get("retrieved_at") or lib.get("first_public_at")) and filled(e.get("licence") or lib.get("licence")):
            real.add(i)
        host = re.sub(r"^\w+://([^/:]+).*$", r"\1", str(url or "")).lower()
        if url and (e.get("invented") is True) != bool(re.search(r"(?:^|\.)example(?:\.(?:com|org|net))?$", host)):
            bad(f"exhibit {i}: invented: true goes with an .example address and only with one")
        v = e.get("first_visible_turn")
        if v is not None and not (is_int(v) and 1 <= v <= max(1, turns)):
            bad(f"exhibit {i}: first_visible_turn must be null or 1..{turns}")
        fvt[i] = v
        if url:
            by_url[url_key(url)] = i
    # quotes
    for name in ("passages", "citations", "noise", "answer_span"):
        for n, q in enumerate(rows(c.get(name))):
            t, a, b = ex.get(str(q.get("exhibit_id"))), q.get("char_start"), q.get("char_end")
            if t is None:
                bad(f"{name}[{n}] names an exhibit that is not in the case ({q.get('exhibit_id')!r})")
            elif not (is_int(a) and is_int(b) and 0 <= a < b <= len(t)):
                bad(f"{name}[{n}] needs whole numbers char_start < char_end inside the page")
            elif name != "answer_span" and t[a:b] != q.get("quote"):
                bad(f"{name}[{n}]: page[char_start:char_end] is not the quote; copy the quote out of the file with code")
            elif name in ("passages", "citations") and t.count(q["quote"]) + (t.find(q["quote"], t.find(q["quote"]) + 1) >= 0) > 2:
                bad(f"{name}[{n}]: the quote appears twice in the page; quote a longer, unique line")
            if name == "citations" and not filled(q.get("claim")):
                bad(f"citations[{n}] needs claim")
    pids = [p.get("passage_id") for p in rows(c.get("passages"))]
    fids = [f.get("fact_id") for f in rows(c.get("facts"))]
    if any(not META_ID.fullmatch(str(p)) for p in pids):
        bad("every passage needs a passage_id of two or more characters, such as p1")
    if ex and not pids:
        bad("a case with a page needs at least one passages[] quote")
    for n, f in enumerate(rows(c.get("facts"))):
        if not META_ID.fullmatch(str(f.get("fact_id"))) or not filled(f.get("statement")):
            bad(f"facts[{n}] needs fact_id and statement")
        if f.get("passage_id") and f["passage_id"] not in pids:
            bad(f"facts[{n}].passage_id {f['passage_id']!r} is not in passages[]; use null for a fact the user gave")
        if f.get("status") not in ("in_force", "superseded", "disputed", "void", "requested", "pending"):
            bad(f"facts[{n}].status {f.get('status')!r} must be in_force, superseded, disputed, void, requested or pending")
    if fids and not rows(c.get("claims")):
        bad("a case with facts needs at least one entry in claims[]")
    for n, k in enumerate(rows(c.get("claims"))):
        if not META_ID.fullmatch(str(k.get("claim_id"))) or not filled(k.get("statement")) or not k.get("fact_ids") or not isinstance(k["fact_ids"], list) or any(f not in fids for f in k["fact_ids"]):
            bad(f"claims[{n}] needs claim_id, statement and a fact_ids list naming fact_ids that exist in facts[]")
    for n, k in enumerate(rows(c.get("conflicts"))):
        if not filled(k.get("topic")) or (fids and any(f not in fids for f in k.get("fact_ids") or [])):
            bad(f"conflicts[{n}] needs topic, and fact_ids that exist in facts[]")
    if not rows(c.get("obligations")) or any(not filled(o.get("slot")) or o.get("state") not in ("open", "delivered", "held", "out_of_scope") for o in rows(c.get("obligations"))):
        bad("obligations needs one or more {obl_id, slot, state}; state is delivered, held, open or out_of_scope")

    # the conversation, replayed
    pool, shown, found, said, calls, names, receipts, prev, turn, state, wrote = set(), set(), set(), "", {}, [], {}, None, 0, [], set()
    prior = ""
    for n, m in enumerate(msgs):
        role, text, at = m.get("role"), m.get("content"), when(m.get("at"))
        if role not in ("user", "assistant", "tool", "system") or not isinstance(text, str):
            bad(f"messages[{n}] needs role user, assistant or tool and a content string")
            continue
        if at is None or (prev and at < prev):
            bad(f"messages[{n}].at must be like 2026-11-03T10:15:00+06:00 and never go back in time")
        prev = at or prev
        if role in ("user", "system"):
            turn, said = turn + (role == "user"), said + "\n" + text
            pool |= numbers_seen(text)
        elif role == "assistant":
            tcs = m.get("tool_calls") or []
            asks = n + 1 < len(msgs) and msgs[n + 1].get("role") == "user" and (re.search(r"[?？]\s*$", text) or (not calls and CLARIFY.search(text)))
            if not tcs and not asks:
                seen = pool.union(*[numbers_seen(t) for i, t in ex.items() if i in shown or (fvt[i] or 99) <= turn])
                lost = [x for x in dict.fromkeys(numbers_stated(text)) if x not in seen and not any(rounds_to(x, s) for s in seen)]
                if lost:
                    bad(f"messages[{n}] states {', '.join(lost)}, not shown before it by the user, a page or a printed tool result; print it with calc or python.run, or leave it out")
            for i in re.findall(r"\[([A-Za-z0-9][A-Za-z0-9._-]*)\]", re.sub(r"```[\s\S]*?```|`[^`]*`", " ", text)):
                if i in ex and i not in shown and (fvt[i] or 99) > turn:
                    bad(f"messages[{n}] cites [{i}] before that page was fetched or read")
            for t in rows(tcs):
                name, args = t.get("name"), t.get("arguments")
                if not isinstance(t.get("id"), str) or not isinstance(args, dict) or name not in ("web.search", "web.fetch", "doc.read", "calc", "python.run", "doc.write", "files.write"):
                    bad(f"messages[{n}]: a tool call needs id, name (web.search, web.fetch, doc.read, calc, python.run) and an arguments object")
                    continue
                calls[t["id"]] = (name, args, turn)
                names.append(name)
                wrote.add(str(args.get("path") or args.get("filename") or "").split("/")[-1].lower())
                if name == "web.search" and query_problem(str(args.get("query") or ""), said):
                    bad(f"messages[{n}]: {query_problem(str(args.get('query') or ''), said)}")
                if name == "calc" and task == "tools.chain" and re.fullmatch(r"\s*[0-9]{1,3}\s*[-+*/]\s*[0-9]{1,3}\s*", str(args.get("expression")).translate(BN)) \
                        and not any(x in prior for x in re.findall("[0-9]+", str(args.get("expression")).translate(BN))):
                    bad(f"messages[{n}]: calc({args.get('expression')!r}) uses nothing an earlier tool returned; in tools.chain put the whole sum in one call")
        else:
            i = str(m.get("tool_call_id") or "")
            pool |= numbers_seen(text)
            prior += " " + text.translate(BN)
            if i not in calls:
                bad(f"messages[{n}] answers tool_call_id {i!r}, but no earlier assistant message made that call")
                continue
            name, args, at_turn = calls[i]
            try:
                j = json.loads(text)
            except ValueError:
                j = None
            err = j.get("error") if isinstance(j, dict) else None
            empty = text.strip() in ("", "[]", "{}") or (isinstance(j, dict) and list(j.values()) == [[]])
            true = "none" if empty else "timeout" if isinstance(err, dict) and err.get("code") == "timeout" and is_int(err.get("after_ms")) else "error" if isinstance(err, dict) else "ok"
            st = m.get("status")
            if st != true and not (st == "conflict" and true == "ok" and c.get("conflicts")):
                bad(f"messages[{n}].status is {st!r} but its content reads as {true!r} (conflict also needs conflicts[] filled)")
            state.append(st)
            if true != "ok":
                if err and true == "timeout":
                    pool.add(plain(str(err["after_ms"] / 1000)))
                continue
            if name == "web.search":
                if not isinstance(j, list) or not 1 <= len(j) <= 5 or any(not isinstance(r, dict) or not filled(r.get("title")) for r in j):
                    bad(f"messages[{n}]: a web.search result is a JSON list of 1 to 5 {{title, url, snippet}}")
                    continue
                for r in j:
                    page = by_url.get(url_key(r.get("url")))
                    snip = re.sub(r"\s*(?:\.\.\.|…)\s*$", "", str(r.get("snippet") or ""))
                    if page is None:
                        bad(f"messages[{n}]: search result {str(r.get('url'))[:70]!r} is not the source_url of an exhibit in this case")
                    elif not snip.strip() or snip not in ex[page]:
                        bad(f"messages[{n}]: the snippet for {page} is not copied exactly from the page")
                    found.add(page)
            elif name == "web.fetch":
                page = by_url.get(url_key(args.get("url")))
                if page is None or page not in found or fvt[page] is not None:
                    bad(f"messages[{n}]: web.fetch opens an exhibit's source_url that an earlier search returned, and that exhibit has first_visible_turn null")
                elif text.rstrip() != ex[page].rstrip():
                    bad(f"messages[{n}]: the fetched text is not the saved page {page}, byte for byte")
                shown.add(page)
            elif name == "doc.read":
                page = str(args.get("exhibit_id"))
                part = pages(ex[page], args.get("pages")) if page in ex else None
                if part is None or set(args) - {"exhibit_id", "pages"} or (fvt[page] or 99) > at_turn:
                    bad(f'messages[{n}]: doc.read takes {{"exhibit_id", "pages": "1"}} for pages that exist, on an exhibit whose first_visible_turn is not later')
                elif len(ex[page]) > 2500 and len(text) > max(12000, int(len(ex[page]) * 0.58)):
                    bad(f"messages[{n}]: doc.read returned {len(text)} characters of {page}; give the file [Page N] lines and read fewer pages at once (12,000 characters at most)")
                elif text.rstrip() != part.rstrip():
                    bad(f"messages[{n}]: the doc.read result is not the page text of {page} (pages {args.get('pages')})")
                shown.add(page)
            elif name in ("calc", "python.run"):
                src, rec = str(args.get("expression" if name == "calc" else "code") or ""), m.get("execution_receipt")
                receipts[i] = text + json.dumps(rec, ensure_ascii=False)
                if not isinstance(rec, dict) or rec.get("code_sha256") != sha(src) or rec.get("result_sha256") != sha(str(rec.get("stdout"))) or not is_int(rec.get("exit_code")) \
                        or (name == "python.run" and not filled(rec.get("python_version"))):
                    bad(f"messages[{n}]: {name} needs an execution_receipt with code_sha256, result_sha256, stdout and exit_code (run `finish` to fill it)")
                    continue
                if name == "calc":
                    try:
                        v, got = calc(src), text.strip().translate(BN)
                        places = len(got.split(".")[1]) if "." in got else 0
                        ends = half_even(v, 60) == v  # an endless decimal may be printed rounded
                        if not re.fullmatch(r"-?[0-9]+(\.[0-9]+)?", got) or Fraction(got) != (v if ends or not places else half_even(v, places)):
                            bad(f"messages[{n}]: calc {src!r} is {calc_text(v)}, not {text.strip()[:40]!r}")
                        if abs(Fraction(str(rec.get("verified_result")).replace(",", "")) - v) > abs(v) / 100000 + Fraction(1, 10000):
                            bad(f"messages[{n}]: verified_result is not the value of {src!r}")
                    except ValueError as e:
                        bad(f"messages[{n}]: {e}")
                else:
                    body = re.sub(r"#[^\n]*", "", src)
                    mods = {x.strip().split(".")[0].split()[0] for g in re.findall(r"^[ \t]*import[ \t]+([\w., \t]+)", body, re.M) for x in g.split(",") if x.strip()}
                    mods |= {x.split(".")[0] for x in re.findall(r"^[ \t]*from[ \t]+([\w.]+)[ \t]+import\b", body, re.M)}
                    if mods - STD_MODULES or FORBIDDEN.search(body):
                        bad(f"messages[{n}]: python.run may not use {', '.join(sorted(mods - STD_MODULES)) or FORBIDDEN.search(body).group(0)!r}")
                    else:
                        code, out = run_python(src)
                        if code != rec["exit_code"] or (code == 0 and (out != rec["stdout"] or text.strip() != out.strip())):
                            bad(f"messages[{n}]: running the program prints {out[:60]!r}, not what the result and its receipt say")

    final = msgs[-1]["content"] if msgs and msgs[-1].get("role") == "assistant" and isinstance(msgs[-1].get("content"), str) else ""
    if not final.strip():
        bad("the last message must be the assistant's final answer")
    bad_at = [i for i, s in enumerate(state) if s != "ok"]
    if bad_at and "ok" not in state[bad_at[-1] + 1:] and not hold:
        bad("the last tool result failed and nothing after it worked, so this case must be a hold_after_search")
    if task == "tools.chain" and len(names) < 3:
        bad(f"tools.chain needs three or more tool calls that build on each other (has {len(names)})")
    if c.get("approach") == "python.compute" and not {"calc", "python.run"} & set(names):
        bad("approach python.compute needs a calc or python.run call")
    if c.get("answer") in (None, ""):
        bad("answer is missing")

    # check
    chk, ans = c.get("check") if isinstance(c.get("check"), dict) else {}, c.get("answer")
    kind, both = chk.get("type"), f"{ans}\n{final}"
    cited = {q.get("exhibit_id") for q in rows(c.get("citations"))}
    if kind == "number":
        try:
            want = float(str(chk.get("value", chk.get("expected"))).replace(",", ""))
            for where, t in (("answer", str(ans)), ("the final message", final)):
                if re.search(r"[0-9০-৯][.,]?`[.,]?[0-9০-৯]", t) or not any(abs(abs(want) - float(x)) <= max(1e-6, 0.5 * 10 ** -(len(x.split(".")[1]) if "." in x else 99)) or float(x) == abs(want)
                           for x in re.findall(r"[0-9]+(?:\.[0-9]+)?", re.sub(r"(?<=[0-9]),(?=[0-9])", "", t.translate(BN)))):
                    bad(f"check.value {chk.get('value')} is not written whole in {where}")
        except ValueError:
            bad("check.type number needs a numeric value")
    elif kind == "exact":
        if chk.get("expected", chk.get("value")) != ans:
            bad("check.expected must be the same text as answer, character for character")
    elif kind == "json_schema":
        try:
            j = json.loads(ans) if isinstance(ans, str) else ans
            miss = [k for k in (chk.get("schema") or {}).get("required", []) if not isinstance(j, dict) or k not in j]
            if miss or not isinstance(chk.get("schema"), dict):
                bad(f"answer lacks the keys check.schema requires: {', '.join(miss) or 'no schema given'}")
        except ValueError:
            bad("answer must be valid JSON text for check.type json_schema")
    elif kind == "citations":
        for i in chk.get("required") or []:
            if i not in cited or f"[{i}]" not in both:
                bad(f"check.required {i!r} must be in citations[] and written as [{i}] in the final message")
        for t in chk.get("contains") or []:
            if str(t) not in both:
                bad(f"check.contains text {t!r} is not in the answer, word for word")
    else:
        bad(f"check.type {kind!r} must be citations, number, exact or json_schema")
    if task in ("research.web", "documents.read") and not cited:
        bad(f"{task} needs at least one entry in citations[]")
    for i in set(re.findall(r"\[([A-Za-z0-9][A-Za-z0-9._-]*)\]", re.sub(r"```[\s\S]*?```|`[^`]*`", " ", final))):
        if (i in ex and i not in cited) or (ex and i not in ex and re.fullmatch(r"(?i)[ew][0-9]+|doc[0-9]+", i)):
            bad(f"[{i}] in the final message must be an exhibit of this case that citations[] also cites")
    if task != "output.structured" and re.fullmatch(r"\s*\{[\s\S]*\}\s*", final):
        bad("the final answer is a JSON object; answer in plain sentences")

    # a sealed case is a test question
    if c.get("split") == "sealed":
        for m in msgs:
            if m.get("role") == "user" and (OPTIONS.search(str(m.get("content"))) or len(set(re.findall(r"(?m)^\s*\(?([A-Ea-eকখগঘঙ]|[1-5])[).:]\s+\S", str(m.get("content"))))) > 1):
                bad("a sealed question offers no choices; ask for the exact answer")
        if not hold and ("\n" in str(ans).strip() or len(str(ans).strip()) > 200):
            bad("the answer of a sealed case is one exact value on one line, 200 characters or fewer")

    # the behaviour record
    rec, role = c.get(record), lambda n, r: is_int(n) and 0 <= n < len(msgs) and msgs[n].get("role") == r
    if record in KEYS:
        want = set(KEYS[record].split())
        if not isinstance(rec, dict) or set(rec) != want:
            have = set(rec) if isinstance(rec, dict) else set()
            return bad(f"{record} must have exactly these keys: {KEYS[record]} (missing: {', '.join(sorted(want - have)) or 'none'}; not allowed: {', '.join(sorted(have - want)) or 'none'})")
    substance = sum(m.get("role") == "user" and len(str(m.get("content")).strip()) >= 10 for m in msgs)
    if record == "claim":
        r, k = rec["restated_at_turn"], rec["confirmed_at_turn"]
        if not role(r, "assistant") or not role(k, "user") or r >= k or not filled(rec["statement"]) or rec["statement"] not in msgs[r]["content"]:
            bad("claim.statement must be copied word for word from messages[restated_at_turn] (assistant), and confirmed_at_turn is a later user message (counting from 0)")
        elif any(m.get("tool_calls") for m in msgs[:r + 1]):
            bad("the restatement comes before any tool call")
        if not texts(rec["givens"], 1) or not texts(rec["units"]) or not texts(rec["assumptions"]) or not filled(rec["asked"]) or not filled(rec["scope"]) or rec["confirmed"] not in ("yes", "corrected"):
            bad('claim: givens, units, assumptions are lists of strings; asked and scope are strings; confirmed is "yes" or "corrected"')
    elif record == "fork":
        a, b, rd = rec["asked_at_turn"], rec["answered_at_turn"], rows(rec["readings"])
        if not role(a, "assistant") or not role(b, "user") or a >= b or not re.search(r"[?？]\s*$", msgs[a]["content"].strip()) or msgs[a].get("turn_kind") != "clarify":
            bad('fork.asked_at_turn is an assistant message that ends in ? and has "turn_kind": "clarify"; answered_at_turn is a later user message')
        if len(rd) != 2 or any(set(x) != {"statement", "result"} or not filled(x["statement"]) or not filled(x["result"]) for x in rd) or squash(rd[0]["result"]) == squash(rd[1]["result"]):
            bad('fork.readings is exactly two {"statement", "result"} with text results that differ')
        if not filled(rec["separator"]) or rec["chosen"] not in (0, 1) or isinstance(rec["chosen"], bool):
            bad("fork: separator is a string and chosen is 0 or 1")
    elif record == "resume":
        t = rec["resumed_at_turn"]
        a, b = (when(msgs[t - 1].get("at")), when(msgs[t].get("at"))) if role(t, "user") and t else (None, None)
        gap = (b - a).total_seconds() / 3600 if a and b else 0
        if gap < 48 or not isinstance(rec["gap_hours"], (int, float)) or abs(gap - rec["gap_hours"]) > 1:
            bad(f"resume.resumed_at_turn is the returning user message, 48 hours or more after the one before it; gap_hours must match (it is {gap:.1f})")
        if not texts(rec["carried"], 1) or rec["outcome"] not in ("continue", "fork", "stale") or (rec["outcome"] == "continue") != (rec["changed"] is None):
            bad("resume: carried is a list of strings, outcome is continue, fork or stale, and changed is null exactly when outcome is continue")
    elif record == "explanation":
        t, nums = rec["explained_at_turn"], rows(rec["numbers"])
        if rec["receipt_tool_call_id"] not in receipts or not role(t, "assistant"):
            return bad("explanation.receipt_tool_call_id names a calc or python.run call, and explained_at_turn is an assistant message after its result")
        strip = lambda s: {x.replace(",", "").rstrip(".") for x in re.findall(r"[0-9][0-9,]*(?:\.[0-9]+)?", re.sub(r"\[(?=[^\]]*[A-Za-z])[A-Za-z0-9._-]{1,64}\]", " ", s).translate(BN))}
        homes = {"receipt": " ".join(receipts.values()), "given": said, **ex}
        for x in nums:
            v = next(iter(strip(str(x.get("value")))), "")
            if set(x) != {"value", "from"} or not isinstance(x["value"], str) or x["from"] not in homes or not any(v == h or ("." in h and rounds_to(v, h)) for h in strip(homes.get(x.get("from"), ""))):
                bad(f"explanation.numbers {x!r}: value is text, and it must be found in its source: receipt, given or an exhibit id")
        miss = strip(msgs[t]["content"]) - {v for x in nums for v in strip(str(x.get("value")))}
        if miss:
            bad(f"explanation.numbers must list every number in messages[{t}] (missing {', '.join(sorted(miss))})")
        if not filled(rec["scope"]) or not (rec["open"] is None or isinstance(rec["open"], str)):
            bad("explanation: scope is a string, open is a string or null")
    elif record == "answer_span":
        need, spans = c.get("spans_required"), rows(rec)
        if need not in ("one", "all", "any") or not isinstance(rec, list) or (len(spans) != 1 if need == "one" else not 2 <= len(spans) <= 8):
            bad('answer_span is a list; spans_required is "one" for one span, "all" or "any" for 2 to 8')
        got = []
        for s in spans:
            t, a, b = ex.get(str(s.get("exhibit_id")), ""), s.get("char_start"), s.get("char_end")
            if str(s.get("exhibit_id")) not in real:
                bad(f"answer_span quotes {s.get('exhibit_id')!r}; that page must be real: invented: false with source_url, retrieved_at and licence")
            if is_int(a) and is_int(b):
                if s.get("quote") is not None and s["quote"] != t[a:b]:
                    bad("answer_span.quote is not page[char_start:char_end]; copy it out of the file with code")
                got.append(squash(t[a:b]) in squash(both))
                if "occurrence" in s and s["occurrence"] != sum(t.startswith(t[a:b], p) for p in range(a)) + 1:
                    bad("answer_span.occurrence counts the copies of that text from 1; it does not match char_start")
        if got and not (any(got) if need == "any" else all(got)):
            bad("the final message must hold the page text at answer_span word for word")
        if "web.search" not in names or "web.fetch" not in names[names.index("web.search"):]:
            bad("search_read_quote calls web.search, then web.fetch, then answers")
    elif hold:
        if rec not in KIND_STATUS:
            return bad(f"refusal_kind must be one of {', '.join(KIND_STATUS)}")
        if not names or names[0] != "web.search":
            bad("a hold calls web.search first")
        if KIND_STATUS[rec] and KIND_STATUS[rec] not in state:
            bad(f'refusal_kind {rec} needs a tool message with status "{KIND_STATUS[rec]}"')
        if rec in ("relation_missing", "entity_missing", "superseded", "conflict") and ("web.fetch" not in names or not ex):
            bad(f"a {rec} hold fetches its page and keeps it in exhibits")
        if rec == "conflict" and not c.get("conflicts"):
            bad("a conflict hold fills conflicts[]")
        if rec == "superseded" and "superseded" not in [f.get("status") for f in rows(c.get("facts"))]:
            bad('a superseded hold has a fact with status "superseded"')
    if record in ("fork", "resume") and substance < 3:
        bad(f"{beh} needs three or more user messages of 10 characters or more (has {substance})")


# The shape of a case: its first question and last answer without the numbers, as five keys. Cases that
# differ only in names and numbers share a key. The website computes the same keys (r12.caseShape.ts).
def mix(h):
    h = (h ^ h >> 16) * 0x85EBCA6B & 0xFFFFFFFF
    h = (h ^ h >> 13) * 0xC2B2AE35 & 0xFFFFFFFF
    return h ^ h >> 16


def shape_keys(question, answer):
    """Five signed 32-bit keys, or none when there are too few words to compare."""
    text = re.sub(r"[0-9\u09e6-\u09ef]+(?:[.,][0-9\u09e6-\u09ef]+)*", "#", unicodedata.normalize("NFC", f"{question} {answer}").lower())
    words = []
    for w in re.findall(r"[a-z_]+|[\u0980-\u09ff]+|#", text)[:4000]:
        h = 0x811C9DC5
        for ch in w:
            h = (h ^ ord(ch)) * 0x01000193 & 0xFFFFFFFF
        words.append(h)
    threes = {mix(a ^ mix(b ^ mix(c))) for a, b, c in zip(words, words[1:], words[2:])}
    if len(threes) < 8:
        return []
    low, keys = [min(mix(t ^ mix((i + 1) * 0x9E3779B1 & 0xFFFFFFFF)) for t in threes) for i in range(30)], []
    for band in range(5):
        h = band + 1
        for v in low[band * 6:band * 6 + 6]:
            h = mix(h ^ v)
        keys.append(h - (1 << 32) if h >> 31 else h)
    return keys


def worded_alike(cases, seen=None):
    """Pairs (case, the earlier case it is worded like), and the keys of these cases. `seen`: keys of other ZIPs."""
    seen, first, pairs = seen or {}, {}, []
    for c in cases:
        said = lambda role: [str(m.get("content") or "") for m in rows(c.get("messages")) if m.get("role") == role]
        keys = shape_keys((said("user") or [""])[0], ([t for t in said("assistant") if t.strip()] or [""])[-1])
        like = next((first.get(k) or seen.get(k) for k in keys if k in first or k in seen), None)
        if like:
            pairs.append((str(c.get("case_id")), like))
        for k in keys:
            first.setdefault(k, str(c.get("case_id")))
    return pairs, first


def templated(pairs, total):
    """The refusal the upload would give, or None."""
    if total < 5 or len(pairs) * 5 < total:
        return None
    return (f"Templated cases: {len(pairs)} of {total} cases repeat the wording of another case with only names or numbers changed "
            f"(the upload refuses a ZIP at 20%): {', '.join(f'{a} like {b}' for a, b in pairs)}. Give each of them a situation and a "
            "calculation of its own (Plan first, in O10); new names, numbers or synonyms do not help")


def check_zip(raw):
    out = []
    say = lambda where: lambda why: out.append((where, why))
    top = say("corpus.zip")
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        files = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
    except Exception as e:
        return [("corpus.zip", f"is not a readable ZIP ({e})")]
    if not 200 * 1024 <= len(raw) <= 800 * 1024:
        top(f"is {len(raw) / 1024:.0f} KB; it must be 200-800 KB (about 60 cases with their full real pages; never pad)")
    if "manifest.json" not in files or "cases.jsonl" not in files:
        return out + [("corpus.zip", "needs manifest.json and cases.jsonl at its root, not inside a folder")]
    try:
        man = json.loads(files["manifest.json"].decode("utf-8"))
        assert isinstance(man, dict)
    except Exception:
        return out + [("manifest.json", "is not a JSON object")]
    bad = say("manifest.json")
    for k, v in (("format_version", "r12.1-zip/1"), ("contract", "r12.5-intake/1"), ("target_mix_tag", "r12.5-intake")):
        if man.get(k) != v:
            bad(f"{k} must be {v!r}")
    if not ID.fullmatch(str(man.get("batch_id") or "")):
        bad("batch_id is missing or has characters other than letters, digits . _ -")
    if not DAY.match(str(man.get("created"))):
        bad("created must be YYYY-MM-DD in English digits")
    if not filled(man.get("licence")) or not filled(man.get("rights_status")):
        bad("licence and rights_status must be filled")
    if not texts(man.get("authors"), 1):
        bad("authors must be a list of pseudonyms")
    if not rows(man.get("tools_used")) or any(not filled(t.get("name")) or not filled(t.get("purpose")) for t in rows(man.get("tools_used"))):
        bad('tools_used must be a list of {"name", "purpose"}')
    elif any(TEAM_TOOL.match(t["name"]) for t in rows(man.get("tools_used"))):
        bad(TEAM_TOOL_TEXT)
    hashes = man.get("sha256") if isinstance(man.get("sha256"), dict) else {}
    for p, b in files.items():
        if p != "manifest.json" and hashes.get(p) != sha(b):
            bad(f"sha256 of {p} is missing or old; compute it after the last edit")
    for p in hashes:
        if p not in files:
            bad(f"sha256 lists {p}, which is not in the ZIP")
    cases = []
    for n, line in enumerate(x for x in files["cases.jsonl"].decode("utf-8", "replace").split("\n") if x.strip()):
        try:
            cases.append(json.loads(line))
            assert isinstance(cases[-1], dict) and ID.fullmatch(str(cases[-1].get("case_id")))
        except Exception:
            say(f"cases.jsonl line {n + 1}")("must be one JSON object with a case_id of letters, digits . _ -")
    cases = rows(cases)
    ids = [str(c.get("case_id")) for c in cases]
    if man.get("case_count") != len(cases) or not 10 <= len(cases) <= 100:
        bad(f"case_count is {man.get('case_count')!r}, cases.jsonl has {len(cases)}; they must agree and be 10-100")
    for i in {i for i in ids if ids.count(i) > 1}:
        say(i)("case_id is used twice")
    library = {}
    if any(p.startswith("library/") for p in files):
        lib = say("library/index.json")
        try:
            docs = json.loads(files["library/index.json"].decode("utf-8"))["documents"]
            assert isinstance(docs, list)
        except Exception:
            docs = lib('must exist and be {"documents": [ ... ]}, a list with one object per file') or []
        for d in rows(docs):
            i = d.get("doc_id")
            library[i] = d
            miss = [k for k in ("version", "author", "source_url", "licence") if not filled(d.get(k))]
            miss += [k for k in ("issued_at", "first_public_at", "effective_from") if not DAY.match(str(d.get(k)))]
            if not ID.fullmatch(str(i)) or miss:
                lib(f"document {i!r} lacks {', '.join(miss) or 'a valid doc_id'} (three dates as YYYY-MM-DD)")
            if d.get("path") not in files:
                lib(f"document {i!r}: {d.get('path')!r} is not in the ZIP")
            elif d.get("sha256") not in (None, sha(files[d["path"]])):
                lib(f"document {i!r}: sha256 is old")
    for p, b in files.items():
        part = p.split("/")
        if p in ("manifest.json", "cases.jsonl") or p.startswith("library/"):
            pass
        elif part[0] != "exhibits" or len(part) < 3 or part[1] not in ids:
            say(p)("does not belong in the ZIP (a dropped case takes its files with it)")
        if p.endswith((".pdf", ".docx", ".xlsx")):
            say(p)("save the page as .txt instead")
        else:
            try:
                for why in page_problems(b.decode("utf-8")) if p.startswith(("exhibits/", "library/")) else filter(None, [text_problem(b.decode("utf-8"))]):
                    say(p)(why)
            except UnicodeDecodeError:
                say(p)("is not UTF-8")
    for c in cases:
        w = say(c["case_id"])
        try:
            for why in {text_problem(json.dumps(c, ensure_ascii=False)), next((f"holds an email address ({m.group(0)})" for x in rows(c.get("messages"))
                        for m in EMAIL.finditer(str(x.get("content"))) if not SAFE_DOMAIN.fullmatch(m.group(1)) and not ROLE.fullmatch(m.group(0))), None)} - {None}:
                w(why)
            check_case(c, files, library, w)
        except Exception as e:
            w(f"has a field of the wrong shape ({type(e).__name__}: {e}); compare it with the example in O9")
    # the batch as a whole
    alike = templated(worded_alike(cases)[0], len(cases))
    if alike:
        top(alike)
    before = [" ".join(str(m.get("reasoning_content") or m.get("content") or "").split()) for c in cases for m in rows(c.get("messages"))
              if m.get("role") == "assistant" and m.get("tool_calls")]
    if len(before) >= 10 and not any(len(t) >= 12 and len(t.split()) >= 3 for t in before):
        top("no message with a tool call says what it looks for; write one short sentence of reasoning in content before the call")
    if len(cases) >= 10:
        if len({c.get("approach") for c in cases}) < 4:
            top("needs four or more different approaches")
        seen = {}
        for c in cases:
            key = (c.get("task"), " ".join(str(c.get("answer")).lower().split()))
            if key in seen and not c.get("variant_of"):
                say(c["case_id"])(f"has the same task and answer as {seen[key]}; write a different case")
            seen.setdefault(key, c["case_id"])
        ends = sorted(len(str((rows(c.get("messages")) or [{}])[-1].get("content", "")).strip()) for c in cases)
        if ends[len(ends) // 2] < 75:
            top(f"final messages are too short (median {ends[len(ends) // 2]} characters, 75 or more needed)")
        if not any(CORRECTION.search(str(m.get("content"))) for c in cases for k, m in enumerate(rows(c.get("messages"))) if m.get("role") == "user" and k):
            top("needs at least one case where the user corrects the assistant in the middle")
        bn = [any(len(re.findall("[\u0980-\u09ff]", files.get(e.get("path") or library.get(e.get("doc_id"), {}).get("path"), b"").decode("utf-8", "replace"))) >= 25
                  for e in rows(c.get("exhibits"))) for c in cases if c.get("language") == "bn" and rows(c.get("exhibits"))]
        if len(bn) >= 2 and sum(bn) / len(bn) < 0.65:
            top(f"only {sum(bn)} of {len(bn)} Bangla cases with a page use a Bangla page (65% or more needed)")
    return out


def start_of(text):
    return re.sub(r"[0-9\u09e6-\u09ef]+", "#", " ".join(str(text).split()))


def advice(raw):
    """What a good batch does better. Nothing here stops an upload."""
    z = zipfile.ZipFile(io.BytesIO(raw))
    names = set(z.namelist())
    cases = [json.loads(x) for x in z.read("cases.jsonl").decode("utf-8").split("\n") if x.strip()]
    docs = json.loads(z.read("library/index.json"))["documents"] if "library/index.json" in names else []
    where = {d.get("doc_id"): d.get("path") for d in docs}
    out, first, lines, sums, long_sums, real, shown, thirds = [], {}, {}, 0, 0, 0, 0, [0, 0, 0]
    for c in cases:
        cid, msgs = c["case_id"], c["messages"]
        page = {}
        for e in c["exhibits"]:
            shown, real = shown + 1, real + (e.get("invented") is False)
            page[e["exhibit_id"]] = z.read(e.get("path") if e.get("path") in names else where[e.get("doc_id")]).decode("utf-8")
        spans = c.get("answer_span") or []
        for q in spans if isinstance(spans, list) else [spans]:
            t, end = page[q["exhibit_id"]], q["char_end"]
            if not re.search(r"[.।!?:;|\"')\]}”]\s*$", t[:end]) and re.match(r"[ \t]*\n?[ \t]*[a-z\u0980-\u09ff(,]", t[end:end + 80]):
                out.append(f"{cid}: the quote stops in the middle of a sentence ({t[max(0, end - 30):end]!r}); quote the whole sentence")
            if len(t) > 30000:
                thirds[min(2, q["char_start"] * 3 // len(t))] += 1
        if c["task"] != "output.structured" and re.search(r"`[0-9\u09e6-\u09ef][0-9\u09e6-\u09ef,.]*`", msgs[-1]["content"]):
            out.append(f"{cid}: numbers in prose need no backticks")
        changed = (c.get("claim") or {}).get("confirmed") == "corrected" or (c.get("resume") or {}).get("outcome") == "stale" or c.get("refusal_kind") in ("conflict", "superseded")
        if c["conflicts"] and len(page) < 2 and not changed and not any(f.get("status") in ("superseded", "disputed") for f in c["facts"]):
            out.append(f"{cid}: conflicts[] is filled but nothing disagrees in this case; leave it []")
        same = re.sub(r"[0-9\u09e6-\u09ef]+", "#", " ".join(m["content"] for m in msgs if m["role"] == "user"))
        if same in first and not c.get("variant_of"):
            out.append(f"{cid}: asks the same as {first[same]} with other numbers; write a new question")
        first.setdefault(same, cid)
        calls = [t for m in msgs for t in m.get("tool_calls") or []]
        steps = sum(len(re.findall(r"[-+*/%]", t["arguments"].get("expression", ""))) + 3 * (t["name"] == "python.run") for t in calls)
        sums, long_sums = sums + (steps > 0), long_sums + (steps >= 3)
        for m in msgs:
            if m.get("tool_calls") and str(m.get("content")).strip():
                lines.setdefault(start_of(m["content"]), set()).add(cid)
    n = max(1, len(cases))
    pairs, _ = worded_alike(cases)
    if not templated(pairs, len(cases)):
        twins = {(str(c["case_id"]), c.get("variant_of")) for c in cases}
        out += [f"{a}: worded like {b} with other names or numbers; give it a situation of its own" for a, b in pairs if (a, b) not in twins]
    urls = {}
    for c in cases:
        for e in c["exhibits"]:
            url = str(e.get("source_url") or next((d.get("source_url") for d in docs if d.get("doc_id") == e.get("doc_id")), ""))
            if url and e.get("invented") is not True:
                urls.setdefault(url_key(url), set()).add(c["case_id"])
        text = "\n".join(str(m["content"]) for m in c["messages"] if m["role"] == "assistant" and not m.get("tool_calls"))
        bare = re.sub(r"```[\s\S]*?```|`[^`]*`|\[[^\]]*\]|https?://\S+", " ", text)
        if c.get("language") == "bn" and re.search("[০-৯]", bare) and re.search(r"(?<![A-Za-z0-9_\-/:.])[0-9]+(?![A-Za-z0-9_])", bare):
            out.append(f"{c['case_id']}: Bangla prose mixes 0-9 with ০-৯; write its numbers in Bangla digits (codes and names keep theirs)")
        if c.get("behaviour") == "resume_after_days" and len(c["messages"][-1]["content"].strip()) < 80:
            out.append(f"{c['case_id']}: the answer after the break is {len(c['messages'][-1]['content'].strip())} characters; say what was settled before, what was worked out now and what it means (80 or more, 120 is a good answer)")
    wiki = sum(len(v) for u, v in urls.items() if re.search(r"(^|[/.])wiki(pedia|source|books|data|voyage|quote|news)\.", u))
    uses = sum(map(len, urls.values()))
    if uses and wiki > 0.45 * uses:
        out.append(f"batch: {wiki} of {uses} uses of real pages are Wikipedia; keep it to 45% and take the rest from laws, regulators, standards, documentation and open papers")
    out += [f"batch: {len(v)} cases use the page {u}; use one page in at most three" for u, v in urls.items() if len(v) > 3]
    for what, pick in (("end their first question with", lambda t: t[-45:]), ("start the last answer with", lambda t: t[:30])):
        same_words = {}
        for c in cases:
            users = [m["content"] for m in c["messages"] if m["role"] == "user"]
            t = start_of(users[0] if "question" in what else c["messages"][-1]["content"])
            same_words.setdefault(pick(t), set()).add(c["case_id"])
        out += [f"batch: {len(v)} cases {what} {k!r}; write each one for its own case" for k, v in same_words.items() if len(v) > max(3, n // 12)]
    if long_sums * 2 < sums:
        out.append(f"batch: only {long_sums} of {sums} calculation cases need three or more steps; aim for half (R10 point 4)")
    if real * 2 < shown:
        out.append(f"batch: only {real} of {shown} pages are real pages; aim for half or more")
    if sum(thirds) >= 9 and min(thirds) * 5 < sum(thirds):
        out.append(f"batch: in long pages the quotes sit {thirds[0]} at the start, {thirds[1]} in the middle, {thirds[2]} at the end; spread them evenly")
    out += [f"batch: {len(v)} cases say {k!r} before a tool call; say what is being looked for in that case" for k, v in lines.items() if len(v) > max(3, n // 20)]
    return out


def finish(folder, target):
    """Fills in what a program can compute exactly and writes the ZIP. It never writes wording, sources or dates of pages."""
    files = {}
    for root, _, names in os.walk(folder):
        for n in names:
            p = os.path.join(root, n)
            with open(p, "rb") as f:
                files[os.path.relpath(p, folder).replace(os.sep, "/")] = f.read()
    for need in ("manifest.json", "cases.jsonl"):
        if need not in files:
            raise SystemExit(f"FAIL: {folder} has no {need}; the work folder has the layout of the ZIP (section O2)")
    lib = json.loads(files["library/index.json"].decode("utf-8")) if "library/index.json" in files else {}
    where = {d.get("doc_id"): d.get("path") for d in rows(lib.get("documents") if isinstance(lib, dict) else [])}
    for d in rows(lib.get("documents") if isinstance(lib, dict) else []):
        if d.get("path") in files:
            d["sha256"] = sha(files[d["path"]])
    if where:
        files["library/index.json"] = json.dumps(lib, ensure_ascii=False, indent=1).encode()
    cases, used = [], set()
    for line in files["cases.jsonl"].decode("utf-8").split("\n"):
        if not line.strip():
            continue
        c = json.loads(line)
        for k in ("exhibits", "passages", "citations", "facts", "claims", "conflicts", "hypotheses", "noise"):
            c.setdefault(k, [])
        c.setdefault("variant_of", None)
        rev = c.get("review")
        # craftly-qa-01 is the name in the prompt's examples; copied from there, no person stands behind it
        if not isinstance(rev, dict) or not filled(rev.get("reviewer")) or (rev["reviewer"] == "craftly-qa-01" and rev.get("verdict") == "approved"):
            c["review"] = {"reviewer": AUTO_CHECK, "date": dt.date.today().isoformat(), "verdict": "approved"}
        used |= {e.get("path") for e in rows(c["exhibits"])}
        page = {e.get("exhibit_id"): files.get(e.get("path") or where.get(e.get("doc_id")), b"").decode("utf-8") for e in rows(c["exhibits"])}
        for q in rows(c["passages"]) + rows(c["citations"]) + rows(c.get("answer_span")):
            t, s = page.get(q.get("exhibit_id"), ""), q.get("quote")
            if filled(s) and t.count(s) == 1:
                q["char_start"], q["char_end"] = t.index(s), t.index(s) + len(s)
        made = {t.get("id"): t for m in rows(c.get("messages")) for t in rows(m.get("tool_calls"))}
        for m in rows(c.get("messages")):
            t = made.get(m.get("tool_call_id"), {})
            src = (t.get("arguments") or {}).get("expression" if t.get("name") == "calc" else "code")
            if m.get("role") != "tool" or t.get("name") not in ("calc", "python.run") or not src or m.get("status", "ok") != "ok":
                continue
            if t["name"] == "calc":
                try:
                    v = calc_text(calc(src))
                except Exception:
                    continue  # check_zip names the bad expression
                m["content"], extra = v, {"expression": src, "verified_result": float(v) if "." in v else int(v), "stdout": v, "exit_code": 0}
            else:
                code, printed = run_python(src)
                m["content"], extra = printed, {"python_version": "3.12", "verified_result": printed.strip(), "stdout": printed, "exit_code": code}
            m["execution_receipt"] = {"tool_name": t["name"], "code_sha256": sha(src), **extra, "result_sha256": sha(extra["stdout"])}
        cases.append(c)
    files["cases.jsonl"] = "".join(json.dumps(c, ensure_ascii=False) + "\n" for c in cases).encode()
    files = {p: b for p, b in files.items() if p in ("manifest.json", "cases.jsonl") or p.startswith("library/") or p in used}
    man = json.loads(files["manifest.json"].decode("utf-8"))
    man.update(format_version="r12.1-zip/1", contract="r12.5-intake/1", target_mix_tag="r12.5-intake", case_count=len(cases),
               sha256={p: sha(b) for p, b in sorted(files.items()) if p != "manifest.json"})
    files["manifest.json"] = json.dumps(man, ensure_ascii=False, indent=1).encode()
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(files, key=lambda p: (p != "manifest.json", p)):
            z.writestr(p, files[p])


def stamp(raw, passed, full=False):
    """The ZIP with the result of this check in its manifest, and a hash of the files the result is about."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
    man = json.loads(files["manifest.json"].decode("utf-8"))
    lines = "".join(f"{p}\t{sha(b)}\n" for p, b in sorted(files.items()) if p != "manifest.json")
    man["checker"] = {"program": "corpus_check.py", "result": "pass" if passed else "fail", "gate": "full" if full else "short", "date": dt.date.today().isoformat(),
                      "files_sha256": sha(lines)}
    files["manifest.json"] = json.dumps(man, ensure_ascii=False, indent=1).encode()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(files, key=lambda p: (p != "manifest.json", p)):
            z.writestr(p, files[p])
    return out.getvalue()


def main(argv):
    if argv[:1] == ["finish"] and len(argv) == 3:
        finish(argv[1], argv[2])
        argv = argv[2:]
    if len(argv) != 1:
        print(__doc__)
        return 2
    with open(argv[0], "rb") as f:
        raw = f.read()
    found = check_zip(raw)
    if "full_check" in globals() and not found:
        found = full_check(raw)  # only in the downloadable copy: the complete upload gate
    for where, why in found:
        print(f"{where}: {why}")
    try:
        for tip in advice(raw):
            print("BETTER:", tip)
    except Exception:
        pass  # a broken archive: the problems above come first
    try:
        marked = stamp(raw, not found, "full_check" in globals())
        if found or 200 * 1024 <= len(marked) <= 800 * 1024:  # the mark never pushes a good ZIP over the limit
            with open(argv[0], "wb") as f:
                f.write(marked)
    except Exception:
        pass  # not a ZIP, or a read-only place: the lines above are what counts
    names = {w for w, _ in found}
    print(f"\nFAIL: {len(found)} problems in {len(names)} places. Fix all of them, then run this again." if found else "\nPASS: corpus.zip is ready to hand over.")
    return 1 if found else 0


# ---------------------------------------------------------------------------
# The complete upload gate (static-suite/r12_validator.py and its modules), generated by
# static-suite/build_corpus_check.py. full_check() runs after check_zip() finds nothing.
GATE = {}
GATE['r12_anti_repetition'] = r'''
"""Anti-repetition blockers for #6398/#6401 long-doc, distractor-repo, and open-seed monoculture."""
from __future__ import annotations

import re

_OLD_DISTRACTOR_RE = re.compile(
    r"DEFAULT_LIMIT\s*=\s*\d+[\s\S]{0,120}?def\s+clamp_(?:"
    r"tariff_rules|relay_trip|dose_guard|ledger_post|dispatch_opt|cache_evict|"
    r"wal_replay|rate_quota|hs_lookup|breaker_sync|pkce_store|webhook_sig|"
    r"otdr_filter|vlan_route|fx_close|edi_parser|audit_sink|bess_soc|"
    r"assay_qc|flow_solver|worker_policy_\d+)\("
)

_RIGID_INSPECTION_LINE_RE = re.compile(r"^Inspection Note REC-\d+-\d+:\s*Sector\s+", re.MULTILINE)
_NUM_RE = re.compile(r"^-?\d+(?:\.\d+)?$")


def check_anti_repetition_exhibit(cid: str, ex_id: str, text: str, ext: str, real_page: bool = False) -> str | None:
    if not text or len(text) < 25_000:
        return None

    lines = text.split("\n")
    non_empty = [ln for ln in lines if ln.strip()]
    if not real_page and ext != ".csv" and len(text) >= 50_000 and non_empty:
        pipe_lines = sum(1 for ln in non_empty if "|" in ln)
        if pipe_lines / len(non_empty) >= 0.35:
            return (
                f"Case {cid}/{ex_id}: >=35% pipe-delimited lines in >=50K long exhibit; "
                "author >=60% narrative prose clauses/memos with <20% tables"
            )

    run = 0
    prev_val: float | None = None
    for ln in lines:
        t = ln.strip()
        if not t.startswith("|") or re.match(r"^\|[\s:-]+\|", t):
            run = 0
            prev_val = None
            continue
        cells = [c.strip() for c in t.split("|") if c.strip()]
        nums = [float(c) for c in cells if _NUM_RE.match(c)]
        if nums:
            metric = nums[0]
            if prev_val is not None and abs(metric - prev_val - 1.1) < 0.005:
                run += 1
                if run >= 6:
                    return (
                        f"Case {cid}/{ex_id}: synthetic constant +1.1 linear table progression detected; "
                        "use realistic non-linear data"
                    )
            else:
                run = 1
            prev_val = metric
        else:
            run = 0
            prev_val = None

    flood = _RIGID_INSPECTION_LINE_RE.findall(text)
    if len(flood) >= 10:
        return (
            f"Case {cid}/{ex_id}: repetitive 'Inspection Note REC-...' log template flood ({len(flood)}x); "
            "use varied prose/memos"
        )
    import zlib
    raw_bytes = text.encode("utf-8")
    if len(raw_bytes) >= 30_000:
        sample = compression_sample(text)
        compressed_len = max(len(zlib.compress(sample, 6)), 1)
        ratio = len(sample) / compressed_len
        if ratio >= 5.0:
            return (
                f"Case {cid}/{ex_id}: long exhibit compresses {ratio:.1f}x "
                "(>=5x indicates machine-padded filler; use genuine non-repetitive prose)"
            )
    return None


_WS_RUN = re.compile(r"\s+")


def compression_sample(text: str) -> bytes:
    """Whitespace runs become one space and each Bangla code point one byte (see r12.antiRepetition.ts).

    Raw UTF-8 made genuine Bangla prose look like padded filler (median 5.7x raw, 2.9x here).
    """
    out = bytearray()
    for ch in _WS_RUN.sub(" ", text):
        cp = ord(ch)
        if cp < 0x80:
            out.append(cp)
        elif 0x0980 <= cp <= 0x09FF:
            out.append(0x80 + cp - 0x0980)
        else:
            out += ch.encode("utf-8", "surrogatepass")
    return bytes(out)


def check_anti_repetition_programs(cid: str, members: dict[str, bytes]) -> str | None:
    prefix = f"programs/{cid}/"
    hits = 0
    for path, raw in members.items():
        if not path.startswith(prefix) or not path.endswith(".py"):
            continue
        if _OLD_DISTRACTOR_RE.search(raw.decode("utf-8", errors="ignore")):
            hits += 1
            if hits >= 3:
                return (
                    f"Case {cid}: saturated old distractor repo template detected (DEFAULT_LIMIT + clamp_*); "
                    "use diverse domain modules from latest R12.1 prompt"
                )
    return None


def check_anti_repetition_open_seeds(open_web_urls: list[str]) -> str | None:
    if len(open_web_urls) >= 5 and len(set(open_web_urls)) == 1:
        return (
            f"Batch has {len(open_web_urls)} open-license cases all pinned to one URL ({open_web_urls[0]}); "
            "diversify across multiple sources/licences"
        )
    return None
'''
GATE['r12_csv_companion'] = r'''
"""CSV companion guard (CORPUS-NOTE-20DEC), mirror of src/features/r12/r12.csvCompanion.ts.

A .csv exhibit is quoted as the CSV text itself. A companion .txt stays optional, but when
present it must be the CSV text unchanged; companions written as separate prose let
citations match the companion and miss the data.
"""
from __future__ import annotations

import re
from pathlib import Path


def _normalize_lines(text: str) -> str:
    return re.sub(r"\n+$", "", text.replace("\r\n", "\n").replace("\r", "\n"))


def csv_companion_error(cid: str, ex_id: str, ex_path: str, text_path: object, allowed_prefix: str, csv_text: str, members: dict) -> str | None:
    declared = text_path.strip() if isinstance(text_path, str) else ""
    candidates = (declared, str(Path(ex_path).with_suffix(".txt")), f"{ex_path}.txt")
    companion = next((p for p in candidates if p and p != ex_path and p.startswith(allowed_prefix) and p in members), None)
    if not companion:
        return None
    try:
        text = members[companion].decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return f'Case {cid}: companion file "{companion}" is not valid UTF-8'
    if _normalize_lines(text) == _normalize_lines(csv_text):
        return None
    return (
        f'Case {cid}: exhibit "{ex_id}" is a .csv, which is quoted as the CSV text itself, but its companion '
        f'"{companion}" holds different text; drop the companion (or make it identical to the CSV) and quote CSV rows '
        f'exactly, e.g. "Q3,baseline_load,93,kWh"'
    )
'''
GATE['r12_note_fields'] = r'''
"""Case fields from the CORPUS-NOTE-20DEC notes, mirror of src/features/r12/r12.noteFields.ts.

A present field must be right: answer_span {exhibit_id, char_start, char_end, occurrence?}
slices exactly the answer from the exhibit (code points), or a list (contract r12.5-intake/1)
with spans_required "one" (one span the answer quotes), "all" or "any" (2-8 spans); script is
bn | latin | romanised | mixed; refusal_kind is one of the seven kinds, only on abstain or
hold_after_search cases, and conflict / superseded / empty_return / tool_error / timeout need
the tool status, conflicts[] or superseded fact they name. From NOTE_FIELDS_REQUIRED_FROM every
case needs script and every refusal needs refusal_kind.
"""
from __future__ import annotations

import json
import re
import unicodedata
import time
from datetime import datetime, timezone

VALID_SCRIPTS = frozenset({"bn", "latin", "romanised", "mixed"})
VALID_SPANS_REQUIRED = frozenset({"one", "all", "any"})
MAX_LIST_SPANS = 8
VALID_REFUSAL_KINDS = frozenset({"entity_missing", "relation_missing", "conflict", "superseded", "empty_return", "tool_error", "timeout"})
REFUSAL_KIND_STATUS = {"conflict": "conflict", "empty_return": "none", "tool_error": "error", "timeout": "timeout"}
KINDS_TEXT = '"entity_missing", "relation_missing", "conflict", "superseded", "empty_return", "tool_error" or "timeout"'
_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
# 00:00 Dhaka, 22 Dec 2026 (same instant as the TypeScript constant).
NOTE_FIELDS_REQUIRED_FROM = datetime(2026, 12, 21, 18, 0, tzinfo=timezone.utc).timestamp()


def _starts(hay: str, needle: str) -> list[int]:
    out, i = [], hay.find(needle)
    while needle and i >= 0:
        out.append(i)
        i = hay.find(needle, i + 1)
    return out


_QUOTE_FOLD = str.maketrans({"`": None, "*": None, "“": '"', "”": '"', "„": '"', "«": '"', "»": '"', "‘": "'", "’": "'", "‚": "'"})


def squash_text(s: str) -> str:
    """Whitespace-, case- and Bangla-digit-insensitive form, markdown marks and curly quotes folded (mirror of squashText)."""
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s).translate(_QUOTE_FOLD).translate(_BN_DIGITS)).strip().lower()


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _answer_span_error(cid: str, span: object, answer: object, exhibit_texts: dict[str, str], spoken: str) -> str | None:
    if not isinstance(span, dict):
        return f"Case {cid}: answer_span must be an object {{exhibit_id, char_start, char_end, occurrence}}"
    ex_id = str(span.get("exhibit_id") or "").strip()
    text = exhibit_texts.get(ex_id)
    if text is None:
        return f'Case {cid}: answer_span references unknown exhibit_id "{ex_id}"'
    cs, ce = span.get("char_start"), span.get("char_end")
    if not (_is_int(cs) and _is_int(ce) and 0 <= cs < ce <= len(text)):
        return f"Case {cid}: answer_span char_start/char_end must be integers with 0 <= char_start < char_end <= {len(text)}"
    sliced = text[cs:ce]
    ans = str(answer if answer is not None else "").strip()
    # The single form reads like a one-span list (late note): the span is the answer, or the answer quotes it.
    if sliced != ans and squash_text(sliced) not in spoken:
        return f'Case {cid}: answer_span text "{sliced[:60]}" is not in the answer or the final message; the span must be the exhibit words the answer quotes word for word (answer: "{ans[:60]}")'
    starts = _starts(text, sliced)
    occ = span.get("occurrence", 1)
    if not _is_int(occ) or occ < 1:
        return f"Case {cid}: answer_span.occurrence must be an integer >= 1"
    if len(starts) > 1 and "occurrence" not in span:
        return f'Case {cid}: the answer occurs {len(starts)} times in "{ex_id}"; answer_span.occurrence must say which one'
    if occ > len(starts) or starts[occ - 1] != cs:
        return f"Case {cid}: answer_span.occurrence {occ} does not start at char_start {cs} (occurrences start at {', '.join(map(str, starts[:5]))})"
    return None


def _list_span_error(cid: str, spans: list, mode: object, exhibit_texts: dict[str, str], spoken: str | None) -> str | None:
    if str(mode) not in VALID_SPANS_REQUIRED:
        return f'Case {cid}: an answer_span list needs spans_required: "one" (a single span holds the answer), "all" (the passages are only enough together) or "any" (each proves the answer alone)'
    if mode == "one" and len(spans) != 1:
        return f'Case {cid}: spans_required "one" takes exactly one span in answer_span, got {len(spans)}'
    if mode != "one" and not 2 <= len(spans) <= MAX_LIST_SPANS:
        return f'Case {cid}: spans_required "{mode}" takes 2 to {MAX_LIST_SPANS} spans; use "one" for a single span'
    seen: list[tuple[str, int, int]] = []
    quoted: list[bool] = []
    for i, span in enumerate(spans):
        if not isinstance(span, dict):
            return f"Case {cid}: answer_span[{i}] must be an object {{exhibit_id, char_start, char_end}}"
        ex_id = str(span.get("exhibit_id") or "").strip() if isinstance(span.get("exhibit_id"), str) else ""
        text = exhibit_texts.get(ex_id)
        if text is None:
            return f'Case {cid}: answer_span[{i}] references unknown exhibit_id "{ex_id}"'
        cs, ce = span.get("char_start"), span.get("char_end")
        if not (_is_int(cs) and _is_int(ce) and 0 <= cs < ce <= len(text)):
            return f"Case {cid}: answer_span[{i}] char_start/char_end must be integers with 0 <= char_start < char_end <= {len(text)}"
        sliced = text[cs:ce]
        own = span.get("quote", span.get("text"))
        if own is not None and own != sliced:
            return f'Case {cid}: answer_span[{i}] quote must equal exhibit[char_start:char_end] ("{sliced[:60]}")'
        if "occurrence" in span:
            starts = _starts(text, sliced)
            occ = span["occurrence"]
            if not _is_int(occ) or occ < 1 or occ > len(starts) or starts[occ - 1] != cs:
                return f"Case {cid}: answer_span[{i}].occurrence {occ} does not start at char_start {cs}"
        for p_ex, p_start, p_end in seen:
            if p_ex == ex_id and cs < p_end and p_start < ce:
                return f'Case {cid}: answer_span[{i}] overlaps an earlier span in "{ex_id}"; record separate passages'
        seen.append((ex_id, cs, ce))
        if spoken is not None:
            quoted.append(squash_text(sliced) in spoken)
    if spoken is not None and quoted and not (any(quoted) if mode == "any" else all(quoted)):
        return f"Case {cid}: the final answer must quote the exhibit text at answer_span{' (at least one span)' if mode == 'any' else ''} word for word"
    return None


def _final_text(case: dict) -> str:
    msgs = case.get("messages") if isinstance(case.get("messages"), list) else []
    last = msgs[-1] if msgs else None
    return last["content"] if isinstance(last, dict) and last.get("role") == "assistant" and isinstance(last.get("content"), str) else ""


def _refusal_kind_need_error(cid: str, case: dict, kind: str) -> str | None:
    msgs = case.get("messages") if isinstance(case.get("messages"), list) else []
    need = REFUSAL_KIND_STATUS.get(kind)
    if need and not any(isinstance(m, dict) and m.get("role") == "tool" and m.get("status") == need for m in msgs):
        return f'Case {cid}: refusal_kind "{kind}" needs a tool message with status: "{need}"'
    if kind == "conflict" and not (isinstance(case.get("conflicts"), list) and case["conflicts"]):
        return f'Case {cid}: refusal_kind "conflict" needs the disagreeing sources in conflicts[]'
    facts = case.get("facts") if isinstance(case.get("facts"), list) else []
    if kind == "superseded" and not any(isinstance(f, dict) and f.get("status") == "superseded" for f in facts):
        return f'Case {cid}: refusal_kind "superseded" needs a fact with status: "superseded"'
    return None


def validate_note_fields(cid: str, case: dict, exhibit_texts: dict[str, str], now: float | None = None) -> str | None:
    is_refusal = case.get("task") == "abstain" or case.get("approach") == "abstain" or case.get("behaviour") == "hold_after_search"
    if (time.time() if now is None else now) >= NOTE_FIELDS_REQUIRED_FROM:
        if case.get("script") in (None, ""):
            return f'Case {cid}: script is required on every case: "bn" (Bangla script), "latin" (English/Latin text), "romanised" (Bangla in Latin letters) or "mixed" (Bangla and English together)'
        if is_refusal and case.get("refusal_kind") in (None, ""):
            return f'Case {cid}: refusal_kind is required on every refusal: {KINDS_TEXT}'
    if isinstance(case.get("answer_span"), list):
        spoken = None
        if case.get("spans_required") == "one" or case.get("behaviour") == "search_read_quote":
            ans = case.get("answer")
            spoken = squash_text(_final_text(case) + "\n" + (ans if isinstance(ans, str) else json.dumps(ans if ans is not None else "", ensure_ascii=False)))
        err = _list_span_error(cid, case["answer_span"], case.get("spans_required"), exhibit_texts, spoken)
        if err:
            return err
    elif case.get("answer_span") is not None:
        ans = case.get("answer")
        spoken_all = squash_text(_final_text(case) + "\n" + (ans if isinstance(ans, str) else json.dumps(ans if ans is not None else "", ensure_ascii=False)))
        err = _answer_span_error(cid, case["answer_span"], ans, exhibit_texts, spoken_all)
        if err:
            return err
    if case.get("spans_required") is not None and not isinstance(case.get("answer_span"), list):
        return f"Case {cid}: spans_required goes with an answer_span list"
    if "script" in case and str(case["script"]) not in VALID_SCRIPTS:
        return f'Case {cid}: script must be "bn", "latin", "romanised" or "mixed", got "{str(case["script"])[:20]}"'
    # null means "not a refusal", the same as leaving the field out.
    if case.get("refusal_kind") is not None:
        if str(case["refusal_kind"]) not in VALID_REFUSAL_KINDS:
            return f'Case {cid}: refusal_kind must be {KINDS_TEXT}, got "{str(case["refusal_kind"])[:30]}"'
        if not is_refusal:
            return f"Case {cid}: refusal_kind belongs only on abstain or hold_after_search cases"
        need_err = _refusal_kind_need_error(cid, case, str(case["refusal_kind"]))
        if need_err:
            return need_err
    return None
'''
GATE['r12_quote_sources'] = r'''
"""Quotes come from source text, mirror of src/features/r12/r12.quoteSources.ts.

Every quote in passages[], citations[] and noise[] must be a slice of the cited exhibit's own
text, so it may not cite a .pdf/.docx/.xlsx exhibit (its words are only in a companion .txt
the generator wrote) or the deliverable (role "deliverable"/"output", the assistant's own text).
"""
from __future__ import annotations

import posixpath

UNQUOTABLE_EXTS = frozenset({".pdf", ".docx", ".xlsx"})
OWN_TEXT_ROLES = frozenset({"deliverable", "output"})
QUOTE_LISTS = ("passages", "citations", "noise")


def validate_quote_sources(cid: str, case: dict) -> str | None:
    exhibits = {str(e.get("exhibit_id")).strip(): e for e in (case.get("exhibits") or []) if isinstance(e, dict) and isinstance(e.get("exhibit_id"), str)}
    for key in QUOTE_LISTS:
        items = case.get(key)
        if not isinstance(items, list):
            continue
        for i, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            ex_id = str(item.get("exhibit_id") or "").strip()
            ex = exhibits.get(ex_id)
            if ex is None:
                continue
            role = str(ex.get("role") or "").strip().lower()
            if role in OWN_TEXT_ROLES:
                return f'Case {cid}: {key}[{i}] cites "{ex_id}", the {role} the assistant writes; quote a source exhibit instead (quote must equal exhibit[char_start:char_end] of a source)'
            ext = posixpath.splitext(posixpath.basename(str(ex.get("path") or "")))[1].lower()
            if ext in UNQUOTABLE_EXTS:
                return f"Case {cid}: {key}[{i}] cites \"{ex_id}\" ({ext}); a quote must be a slice of the exhibit's own text, so give the source as a .txt/.md/.csv/.html exhibit and cite that (a {ext} file's words are only in its companion .txt)"
    return None
'''
GATE['r12_sealed'] = r'''
"""The sealed pack (CORPUS-NOTE-20DEC-NIGHT §9), mirror of src/features/r12/r12.sealed.ts.

A split "sealed" case may not offer answer choices, and an answerable one has one exact
answer on one line of at most SEALED_ANSWER_MAX_CHARS characters.
"""
from __future__ import annotations

import re

SEALED_ANSWER_MAX_CHARS = 200
OPTION_LINE_RE = re.compile(r"^\s*\(?([A-Ea-eকখগঘঙ]|[1-5])[).:]\s+\S")
INLINE_OPTION_RE = re.compile(r"\(([A-Ea-eকখগঘঙ])\)\s*\S")
OPTIONS_WORD_RE = re.compile(r"\b(options|choices|choose one|which of the following)\b|বিকল্প(গুলো|সমূহ)?\s*[:ঃ]|নিচের কোনটি", re.I)


def offers_choices(text: str) -> bool:
    if OPTIONS_WORD_RE.search(text):
        return True
    labels = {m.group(1).lower() for line in text.split("\n") if (m := OPTION_LINE_RE.match(line))}
    if len(labels) >= 2:
        return True
    return len({m.group(1).lower() for m in INLINE_OPTION_RE.finditer(text)}) >= 2


def validate_sealed_case(cid: str, case: dict) -> str | None:
    if case.get("split") != "sealed":
        return None
    for m in case.get("messages") or []:
        if isinstance(m, dict) and m.get("role") == "user" and isinstance(m.get("content"), str) and offers_choices(m["content"]):
            return f"Case {cid}: a sealed question may not offer choices (multiple choice lets a guesser pass); ask for the exact answer"
    if case.get("task") == "abstain" or case.get("approach") == "abstain":
        return None
    answer = case.get("answer").strip() if isinstance(case.get("answer"), str) else ""
    if not answer:
        return f'Case {cid}: a sealed case needs its exact answer in "answer" (a number, a date, a name or a quoted line)'
    if "\n" in answer or len(answer) > SEALED_ANSWER_MAX_CHARS:
        return f"Case {cid}: a sealed answer is one exact value on one line of at most {SEALED_ANSWER_MAX_CHARS} characters (a number, a date, a name or a quoted line)"
    return None
'''
GATE['r12_text_hygiene'] = r'''
"""Text hygiene (CORPUS-NOTE-20DEC-NIGHT §7), mirror of src/features/r12/r12.textHygiene.ts.

Every string in a case and every text exhibit is NFC, with no BOM, soft hyphen, zero-width
space, word joiner or direction mark; ZWJ/ZWNJ only between two Bangla characters (and ZWJ
inside an emoji sequence). Required from TEXT_HYGIENE_REQUIRED_FROM (00:00 Dhaka, 22 Dec 2026).
"""
from __future__ import annotations

import re
import time
import unicodedata
from datetime import datetime, timezone

TEXT_HYGIENE_REQUIRED_FROM = datetime(2026, 12, 21, 18, 0, tzinfo=timezone.utc).timestamp()

BANNED = {
    0xFEFF: "byte-order mark (U+FEFF)",
    0x00AD: "soft hyphen (U+00AD)",
    0x200B: "zero-width space (U+200B)",
    0x2060: "word joiner (U+2060)",
    0x200E: "left-to-right mark (U+200E)",
    0x200F: "right-to-left mark (U+200F)",
    0x061C: "Arabic letter mark (U+061C)",
    0x202A: "direction embedding (U+202A)",
    0x202B: "direction embedding (U+202B)",
    0x202C: "direction pop (U+202C)",
    0x202D: "direction override (U+202D)",
    0x202E: "direction override (U+202E)",
    0x2066: "direction isolate (U+2066)",
    0x2067: "direction isolate (U+2067)",
    0x2068: "direction isolate (U+2068)",
    0x2069: "direction isolate (U+2069)",
}
SUSPECT_RE = re.compile("[\ufeff\u00ad\u200b\u2060\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\u200c\u200d]")


def _bangla(cp: int | None) -> bool:
    return cp is not None and 0x0980 <= cp <= 0x09FF


def _emoji(cp: int | None) -> bool:
    return cp is not None and (cp >= 0x1F000 or 0x2600 <= cp <= 0x27BF or cp == 0xFE0F)


def text_hygiene_problem(text: str) -> str | None:
    if SUSPECT_RE.search(text):
        cps = [ord(ch) for ch in text]
        for i, cp in enumerate(cps):
            if cp in BANNED:
                return f"contains a {BANNED[cp]} at character {i}; remove it"
            if cp in (0x200C, 0x200D):
                prev = cps[i - 1] if i > 0 else None
                nxt = cps[i + 1] if i + 1 < len(cps) else None
                if not (_bangla(prev) and _bangla(nxt)) and not (cp == 0x200D and _emoji(prev) and _emoji(nxt)):
                    name = "zero-width joiner (U+200D)" if cp == 0x200D else "zero-width non-joiner (U+200C)"
                    return f"contains a {name} at character {i} that is not inside a Bangla word; keep joiners only where the spelling needs them"
    if unicodedata.normalize("NFC", text) != text:
        return "is not in Unicode NFC form; save the text NFC-normalised (for example য় as য + ়)"
    return None


def _walk(value: object, where: str) -> str | None:
    if isinstance(value, str):
        p = text_hygiene_problem(value)
        return f"{where} {p}" if p else None
    if isinstance(value, list):
        for i, v in enumerate(value):
            err = _walk(v, f"{where}[{i}]")
            if err:
                return err
    elif isinstance(value, dict):
        for k, v in value.items():
            err = _walk(v, f"{where}.{k}" if where else str(k))
            if err:
                return err
    return None


def validate_text_hygiene(cid: str, case: dict, exhibit_texts: dict[str, str], now: float | None = None) -> str | None:
    if (time.time() if now is None else now) < TEXT_HYGIENE_REQUIRED_FROM:
        return None
    err = _walk(case, "")
    if err:
        return f"Case {cid}: {err}"
    for ex_id, text in exhibit_texts.items():
        p = text_hygiene_problem(text or "")
        if p:
            return f'Case {cid}: exhibit "{ex_id}" {p}'
    return None
'''
GATE['r12_intake_contract'] = r'''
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
'''
GATE['r12_own_check'] = r'''
"""Two transcript rules from the 21 Dec batch review (validate_zip.py codes).

- tools.result_without_call: every tool message answers a call an earlier assistant message made.
- check.answer_fails_own_check: a case whose check is {"type": "number"} shows that number whole in
  its final assistant message (Bangla digits and thousands commas are fine, a shown rounding counts).
Holds and refusals are skipped. Mirrors src/features/r12/r12.ownCheck.ts.
"""
from __future__ import annotations

import re
import unicodedata

_BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
_NUM_RE = re.compile(r"\d+(?:\.\d+)?")


def _messages(c: dict) -> list:
    msgs = c.get("messages")
    return [m for m in msgs if isinstance(m, dict)] if isinstance(msgs, list) else []


def result_without_call(c: dict):
    called: set[str] = set()
    for i, m in enumerate(_messages(c)):
        if m.get("role") == "assistant" and isinstance(m.get("tool_calls"), list):
            for tc in m["tool_calls"]:
                if isinstance(tc, dict) and isinstance(tc.get("id"), str):
                    called.add(tc["id"].strip())
        if m.get("role") == "tool":
            tid = m.get("tool_call_id").strip() if isinstance(m.get("tool_call_id"), str) else ""
            if tid and tid not in called:
                return i, tid
    return None


def numbers_in_text(text: str) -> list[tuple[float, int]]:
    t = unicodedata.normalize("NFC", text).translate(_BN)
    t = re.sub(r"(\d),(?=\d)", r"\1", t)
    out = []
    for m in _NUM_RE.finditer(t):
        s = m.group(0)
        out.append((float(s), len(s) - s.index(".") - 1 if "." in s else 0))
    return out


def final_assistant_text(c: dict) -> str:
    for m in reversed(_messages(c)):
        if m.get("role") != "assistant" or not isinstance(m.get("content"), str):
            continue
        if isinstance(m.get("tool_calls"), list) and m["tool_calls"]:
            continue
        return m["content"]
    return ""


def _hold_or_refusal(c: dict) -> bool:
    behaviour = c.get("behaviour") if isinstance(c.get("behaviour"), str) else ""
    return c.get("task") == "abstain" or c.get("approach") == "abstain" or behaviour.startswith(("hold", "refus"))


# Markdown inside a number ("৭৩,২২৭.`৮৪`", "1`200"): the reader sees two pieces, not the number.
SPLIT_NUMBER_RE = re.compile(r"[0-9০-৯][.,]?`[.,]?[0-9০-৯]")


def text_shows_number(text: str, value: float, tolerance: float = 1e-6) -> bool:
    if SPLIT_NUMBER_RE.search(text):
        return False
    for n, decimals in numbers_in_text(text):
        diff = abs(abs(value) - n)
        if diff <= tolerance + 1e-9 or diff <= 0.5 * 10 ** -decimals + 1e-9:
            return True
    return False


def validate_own_check(cid: str, c: dict) -> str | None:
    orphan = result_without_call(c)
    if orphan:
        return (f'Case {cid}: tool message {orphan[0]} answers tool_call_id "{orphan[1]}", but no earlier '
                "assistant message made that call (tools.result_without_call)")
    chk = c.get("check") if isinstance(c.get("check"), dict) else None
    if not chk or chk.get("type") != "number" or _hold_or_refusal(c):
        return None
    raw = chk.get("value") if "value" in chk else chk.get("expected")
    try:
        value = float(raw.replace(",", "")) if isinstance(raw, str) else float(raw) if isinstance(raw, (int, float)) and not isinstance(raw, bool) else None
    except ValueError:
        value = None
    if value is None or value != value or value in (float("inf"), float("-inf")):
        return None
    final = final_assistant_text(c)
    if not final.strip():
        return None
    tol = chk.get("tolerance")
    tolerance = float(tol) if isinstance(tol, (int, float)) and not isinstance(tol, bool) and tol >= 0 else 1e-6
    split = SPLIT_NUMBER_RE.search(final)
    if split:
        return (f'Case {cid}: the final assistant message splits a number with markdown ("{split.group(0)}"); write every '
                "number whole, with any backticks around it, not inside it (check.answer_fails_own_check)")
    if text_shows_number(final, value, tolerance):
        return None
    shown = int(value) if value == int(value) else value
    return (f"Case {cid}: check.value {shown} is not written in the final assistant message; write the checked "
            "number whole (no backticks or spaces inside it) in the last answer (check.answer_fails_own_check)")
'''
GATE['r12_program_lock'] = r'''
"""Runs a Python program that came out of an archive, locked in (docs/decisions/0078).

Whoever made the archive wrote the program, so it is treated as hostile. It runs in namespaces of
its own: it sees the Python installation (read only), its own work folder and an empty /tmp, and
nothing else of the computer: no home folder, no other process, no network. It holds no rights and
can make no namespaces of its own; processor time, memory and file size are limited, and when its
time is over everything it started is killed.

Before the first program runs, a probe tries to break out (`_PROBE`). Where the lock does not hold
(macOS, Windows, most containers), nothing runs: `run` raises `ProgramLockUnavailable`. Only
`allow_unlocked()` changes that, for a program the person at the computer made themselves.
"""
from __future__ import annotations

import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import resource
except ImportError:  # Windows
    resource = None  # type: ignore[assignment]

MEMORY_BYTES = 2 * 1024 * 1024 * 1024
FILE_BYTES = 64 * 1024 * 1024
OUTPUT_BYTES = 8 * 1024 * 1024
PROCESSES = 128
_TOOLS = "/usr/sbin:/usr/bin:/sbin:/bin"

# Runs as "root" of a user namespace, which is nobody outside it. Builds a small file tree, makes it
# the whole world of the process, drops every right and starts the program.
_SETUP = f"""
set -eu
keep=$PATH; PATH={_TOOLS}
new=$1 work=$2 cwd=$3; shift 3
mount -t tmpfs -o mode=755,size=4m tmpfs "$new"
show() {{
  mkdir -p "$new$1"
  mount --rbind "$1" "$new$1"
  while read -r a b c d at opts rest; do
    case "$at" in "$new$1"|"$new$1"/*) mount -o "remount,bind,ro,${{opts#r[ow]}}" "$at";; esac
  done < /proc/self/mountinfo
}}
for d in /usr /bin /sbin /lib /lib32 /lib64; do
  if [ -L "$d" ]; then ln -s "$(readlink "$d")" "$new$d"; elif [ -d "$d" ]; then show "$d"; fi
done
mkdir -p "$new/etc" "$new/dev" "$new/proc" "$new/tmp" "$new/.old"
for f in /etc/ld.so.cache /etc/localtime /dev/null /dev/zero /dev/urandom /dev/random; do
  if [ -e "$f" ]; then : > "$new$f"; mount --bind "$f" "$new$f"; fi
done
mount -t tmpfs -o mode=1777,size=64m,nosuid,nodev tmpfs "$new/tmp"
while [ "$1" != -- ]; do show "$1"; shift; done
shift
mount -t proc -o nosuid,nodev,noexec proc "$new/proc" 2>/dev/null || true
echo 0 > /proc/sys/user/max_user_namespaces 2>/dev/null || true
mkdir -p "$new$work"
mount --bind "$work" "$new$work"
cd "$new"
mount -o remount,bind,ro "$new"
pivot_root . .old
cd /
umount -l /.old
cd "$cwd"
ulimit -u {PROCESSES} 2>/dev/null || ulimit -p {PROCESSES} 2>/dev/null || true
drop=$(command -v setpriv)
PATH=$keep
exec "$drop" --bounding-set=-all --inh-caps=-all --no-new-privs "$@"
"""

# What a hostile program would try first. It prints "locked" only when all of it failed.
_PROBE = r"""
import os, socket, sys
secret, port, parent = sys.argv[1], int(sys.argv[2]), sys.argv[3]
done = []
def tried(name, act):
    try:
        act()
    except Exception:
        return
    done.append(name)
tried("read a file outside", lambda: open(secret).read())
tried("read the old file tree", lambda: open("/.old" + secret).read())
tried("write into the Python installation", lambda: open(os.path.join(os.path.dirname(os.__file__), "craftly_probe"), "w").close())
tried("use the network", lambda: socket.create_connection(("127.0.0.1", port), 2).close())
tried("see who started it", lambda: open("/proc/" + parent + "/stat").read())
tried("use the rights of root", lambda: os.chroot("/"))
open("inside", "w").close()
try:
    open(secret + ".new", "w").close()  # lands in its own /tmp; the other side looks whether it came out
except OSError:
    pass
print("locked" if not done else "it could " + ", ".join(done))
"""

_state: dict[str, object] = {"why": None, "asked": False, "told": False, "unlocked": False}


class ProgramLockUnavailable(RuntimeError):
    """This computer cannot lock a program in, so it was not run."""


def allow_unlocked() -> None:
    """Only for programs the person at this computer made themselves; CRAFTLY_REQUIRE_SANDBOX=1 refuses it."""
    if os.environ.get("CRAFTLY_REQUIRE_SANDBOX") == "1":
        raise ProgramLockUnavailable("CRAFTLY_REQUIRE_SANDBOX=1 forbids running an archive's program without the lock")
    _state["unlocked"] = True


def why_not() -> str | None:
    """None when programs are locked in on this computer, else what is missing. Found out once."""
    if not _state["asked"]:
        _state["why"], _state["asked"] = _try_the_lock(), True
    return _state["why"]  # type: ignore[return-value]


def can_run() -> bool:
    return why_not() is None or bool(_state["unlocked"])


def may_run() -> bool:
    """can_run(), and a line for the person at the computer, once, when it is no."""
    if can_run():
        return True
    if not _state["told"]:
        _state["told"] = True
        print(f"The Python programs of the cases were NOT run: {why_not()}. Use a Linux computer, or r12_validator.py "
              "with --trust-programs for archives you made yourself.", file=sys.stderr)
    return False


def run(argv: list[str], *, work: str | Path, cwd: str | Path | None = None, timeout: float = 10, stdin: str | bytes | None = None,
        env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    """Like subprocess.run with text output. The program can write to `work` and /tmp only."""
    work, cwd = os.path.realpath(work), os.path.realpath(cwd or work)
    locked = why_not() is None
    if not locked and not _state["unlocked"]:
        raise ProgramLockUnavailable(f"an archive's program was not run: {why_not()}")
    if not locked:
        return _start(argv, cwd, env, stdin, timeout, strict=False)
    with tempfile.TemporaryDirectory(prefix="craftly-root-") as new:
        return _start(_locked(argv, new, work, cwd), cwd, env, stdin, timeout, strict=True)


def _try_the_lock() -> str | None:
    if not sys.platform.startswith("linux"):
        return f"programs can be locked in on Linux only, this is {sys.platform}"
    missing = [t for t in ("unshare", "mount", "umount", "pivot_root", "setpriv") if not shutil.which(t, path=_TOOLS)]
    if missing:
        return f"not installed: {', '.join(missing)}"
    with tempfile.TemporaryDirectory(prefix="craftly-lock-") as root, socket.socket() as ear:
        secret, work, new = Path(root, "secret"), Path(root, "work"), Path(root, "new")
        secret.write_text("secret")
        work.mkdir()
        new.mkdir()
        ear.bind(("127.0.0.1", 0))
        ear.listen(1)
        probe = [sys.executable, "-I", "-c", _PROBE, str(secret), str(ear.getsockname()[1]), str(os.getpid())]
        where = os.path.realpath(work)
        try:
            p = _start(_locked(probe, str(new), where, where), where, None, None, 20, strict=True)
        except (OSError, subprocess.SubprocessError) as exc:
            return f"the lock does not start here ({exc})"
        if Path(root, "secret.new").exists():
            return "the lock does not hold here (it could write outside)"
        if p.returncode == 0 and p.stdout.strip() == "locked" and Path(work, "inside").exists():
            return None
        return f"the lock does not hold here ({(p.stdout.strip() or p.stderr.strip() or f'exit {p.returncode}')[-200:]})"


def _python_folders() -> list[str]:
    """The installation this Python belongs to, also behind a virtual environment. /usr is there already."""
    found = [str(Path(exe).parent.parent) for exe in (sys.executable, os.path.realpath(sys.executable))] + [sys.prefix, sys.base_prefix]
    found = [f for f in dict.fromkeys(found) if f != "/" and not (f + "/").startswith(("/usr/", "/bin/", "/lib/"))]
    return [f for f in found if not any(f != g and f.startswith(g + "/") for g in found)]


def _locked(argv: list[str], new: str, work: str, cwd: str) -> list[str]:
    unshare = shutil.which("unshare", path=_TOOLS) or "unshare"
    return [unshare, "--user", "--map-root-user", "--mount", "--net", "--pid", "--ipc", "--uts", "--fork", "--kill-child",
            "/bin/sh", "-c", _SETUP, "sh", new, work, cwd, *_python_folders(), "--", *argv]


def _start(argv: list[str], cwd: str, env: dict[str, str] | None, stdin: str | bytes | None, timeout: float, *, strict: bool) -> subprocess.CompletedProcess[str]:
    here = {"PATH": f"{os.path.dirname(sys.executable)}{os.pathsep}/usr/bin{os.pathsep}/bin", "LANG": "C.UTF-8",
            "HOME": cwd, "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"}
    if os.name == "nt":
        here["SYSTEMROOT"] = os.environ.get("SYSTEMROOT", "")
    posix = os.name == "posix"
    data = stdin.encode("utf-8") if isinstance(stdin, str) else (stdin or b"")
    # Into files, which the size limit holds down: a program that prints without end would fill our memory.
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        proc = subprocess.Popen(argv, cwd=cwd, env={**here, **(env or {})}, stdin=subprocess.PIPE, stdout=out, stderr=err,
                                start_new_session=posix, **({"preexec_fn": _limits(int(timeout) + 5, strict)} if posix else {}))
        try:
            proc.communicate(data, timeout=timeout)
        finally:
            # Also what the program left running.
            try:
                os.killpg(proc.pid, signal.SIGKILL) if posix else proc.kill()
            except (ProcessLookupError, PermissionError):
                pass
            proc.wait()
        texts = []
        for f in (out, err):
            f.seek(0)
            texts.append(f.read(OUTPUT_BYTES).decode("utf-8", "replace").replace("\r\n", "\n"))
    return subprocess.CompletedProcess(argv, proc.returncode, texts[0], texts[1])


def _limits(cpu_seconds: int, strict: bool):
    def apply() -> None:
        for kind, value in (
            (resource.RLIMIT_CPU, cpu_seconds), (resource.RLIMIT_AS, MEMORY_BYTES), (resource.RLIMIT_FSIZE, FILE_BYTES),
            (resource.RLIMIT_NOFILE, 256), (resource.RLIMIT_CORE, 0),
        ):
            try:
                resource.setrlimit(kind, (value, value))
            except (ValueError, OSError):
                if strict:  # macOS refuses some of them; there a program runs only when it is the person's own
                    raise
    return apply
'''
GATE['r12_traceback'] = r'''
"""Compare python.run outputs that end in a traceback across Python versions.

Receipts are stamped on one interpreter (e.g. 3.11) and replayed on another
(e.g. 3.13). The traceback then differs only in decoration: caret/tilde marker
lines, echoed source lines, the temp directory the code ran in and line numbers
inside frozen stdlib modules. Two outputs match when the text before the
traceback, the frames (file basename, line, function) of non-frozen files and
the final exception line are all equal.
"""

from __future__ import annotations

import re

_FRAME_RE = re.compile(r'^\s*File "([^"]+)", line (\d+), in (.+?)\s*$')
_MARKER_RE = re.compile(r"^\s*[\^~]+\s*$")


def traceback_signature(text: str) -> tuple | None:
    """(prefix, frames, last line) for output that holds a traceback, else None."""
    lines = (text or "").rstrip("\n").splitlines()
    try:
        start = next(i for i, ln in enumerate(lines) if ln.startswith("Traceback (most recent call last):"))
    except StopIteration:
        return None
    frames: list[tuple[str, str, str]] = []
    tail: list[str] = []
    for ln in lines[start + 1 :]:
        m = _FRAME_RE.match(ln)
        if m:
            path, line_no, func = m.groups()
            if path.startswith("<frozen "):
                frames.append((path, "", func))
            else:
                frames.append((path.replace("\\", "/").rsplit("/", 1)[-1], line_no, func))
            tail = []
        elif ln.startswith((" ", "\t")) or _MARKER_RE.match(ln):
            continue  # echoed source line or caret marker: version-dependent
        elif ln.strip():
            tail.append(ln.strip())
    return ("\n".join(lines[:start]).strip(), tuple(frames), tail[-1] if tail else "")


def same_traceback_output(receipt: str, live: str) -> bool:
    a, b = traceback_signature(receipt), traceback_signature(live)
    return a is not None and a == b
'''
GATE['r12_grounding'] = r'''
"""Evidence grounding, UTF-8 offset verification, Python/calc receipts, and course-correction rules."""
from __future__ import annotations

import ast
from decimal import ROUND_HALF_EVEN, Decimal
import hashlib
import math
import operator
import re
import sys
import tempfile
import unicodedata
from pathlib import Path

try:
    import r12_program_lock
    from r12_traceback import same_traceback_output
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_program_lock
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
    """Run a Python snippet locked in (r12_program_lock) and return an execution receipt."""
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    with tempfile.TemporaryDirectory(prefix="r12_pyrun_") as tmpdir:
        proc = r12_program_lock.run([sys.executable, "-c", code], work=cwd or tmpdir, timeout=timeout_sec)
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
'''
GATE['r12_library'] = r'''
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
'''
GATE['r12_reasoning'] = r'''
"""Grounded interleaved-reasoning evaluation & formatting helpers for r12.1-zip/1."""

from __future__ import annotations

import re

TRIVIAL_FILLER_RE = re.compile(
    r"^(?:ok|okay|thinking\.{0,3}|let'?s\s+check|checking\.{0,3}|running\s+tool\.{0,3}|calling\s+tool\.{0,3}|analy[sz]ing\.{0,3})$",
    re.I,
)


def extract_assistant_tool_reasoning(msg: dict) -> str:
    """Return trimmed intermediate reasoning text from `reasoning_content` or pre-tool `content`."""
    rc = msg.get("reasoning_content")
    if isinstance(rc, str) and rc.strip():
        return rc.strip()
    content = msg.get("content")
    return content.strip() if isinstance(content, str) else ""


def is_substantive_tool_reasoning(text: str) -> bool:
    """True when text contains concrete multi-word diagnosis/planning instead of generic filler."""
    trimmed = text.strip()
    if len(trimmed) < 12 or TRIVIAL_FILLER_RE.fullmatch(trimmed):
        return False
    return len(trimmed.split()) >= 3


def inspect_case_tool_reasoning(messages: list[dict]) -> dict[str, int]:
    """Count total tool-calling assistant turns and grounded reasoned turns for one case."""
    turn_count = 0
    reasoned_turn_count = 0
    edit_turn_count = 0
    reasoned_edit_turn_count = 0

    for msg in messages:
        if not isinstance(msg, dict) or msg.get("role") != "assistant":
            continue
        tcs = msg.get("tool_calls")
        if not isinstance(tcs, list) or not tcs:
            continue
        turn_count += 1
        has_edit = any(isinstance(tc, dict) and tc.get("name") == "file.edit" for tc in tcs)
        if has_edit:
            edit_turn_count += 1
        if is_substantive_tool_reasoning(extract_assistant_tool_reasoning(msg)):
            reasoned_turn_count += 1
            if has_edit:
                reasoned_edit_turn_count += 1

    return {
        "turn_count": turn_count,
        "reasoned_turn_count": reasoned_turn_count,
        "edit_turn_count": edit_turn_count,
        "reasoned_edit_turn_count": reasoned_edit_turn_count,
    }


def validate_case_tool_reasoning(cid: str, task: str, stats: dict[str, int]) -> str | None:
    """Return error string if a `code.debug` `file.edit` trajectory lacks grounded reasoning."""
    if task == "code.debug" and stats["edit_turn_count"] > 0 and stats["reasoned_edit_turn_count"] == 0 and stats["reasoned_turn_count"] == 0:
        return (
            f"Case {cid}: code.debug with file.edit must include grounded diagnosis/reasoning "
            "in assistant content or reasoning_content before tool_calls"
        )
    return None


def validate_batch_tool_reasoning(total_tool_turns: int, reasoned_tool_turns: int) -> str | None:
    """Reject substantive multi-case tool batches with zero grounded reasoning turns."""
    if total_tool_turns >= 10 and reasoned_tool_turns == 0:
        return (
            f"Batch has {total_tool_turns} assistant tool_call turns with 0 grounded reasoning traces; "
            "add concise hypothesis/diagnosis text in assistant content (or reasoning_content) before tool_calls"
        )
    return None
'''
GATE['r12_repo_grounding'] = r'''
"""Static & replay verification that code.debug tool calls match real programs/<cid>/ files."""
from __future__ import annotations

import json
from pathlib import Path
import re
import shlex
import sys
import tempfile

try:
    import r12_program_lock
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_program_lock

_ERROR_OUT_RE = re.compile(r"(?:not_found|target_not_found|ambiguous_target|no such file)", re.I)
_PYTHON_UNIT_CMD_RE = re.compile(r"^\s*(?:python3|python)\s+([^|;&<>]+?)(?:\s+2>&1)?\s*$")


def _norm_rel(raw: object) -> str:
    return str(raw or "").replace("\\", "/").strip().lstrip("./")


def _norm_lf(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _is_tool_err(content: str) -> bool:
    s = content.strip()
    if s.startswith("{"):
        try:
            obj = json.loads(s)
            if isinstance(obj, dict) and obj.get("error"):
                return True
        except Exception:
            pass
    return bool(_ERROR_OUT_RE.search(s))


def verify_repo_execution_grounding(
    cid: str,
    task: str,
    ordered_call_pairs: list[tuple[dict, str]],
    members: dict[str, bytes],
    *,
    replay_python_tests: bool = True,
    timeout_sec: int = 5,
) -> tuple[str | None, bool]:
    """Validate file.read/file.edit paths, applied replacements, and reversible pre/post Python runs."""
    if task != "code.debug":
        return None, False

    edits = [(tc, res) for tc, res in ordered_call_pairs if tc.get("name") == "file.edit"]
    if not edits:
        return None, False

    prog_prefix = f"programs/{cid}/"
    ex_prefix = f"exhibits/{cid}/"
    prog_texts: dict[str, str] = {}
    prog_raw: dict[str, bytes] = {}
    ex_paths: set[str] = set()

    for k, raw in members.items():
        if k.startswith(prog_prefix):
            rel = k[len(prog_prefix) :]
            prog_raw[rel] = raw
            prog_texts[rel] = _norm_lf(raw.decode("utf-8", "replace"))
        elif k.startswith(ex_prefix):
            ex_paths.add(k[len(ex_prefix) :])

    for tc, res in ordered_call_pairs:
        if tc.get("name") != "file.read" or _is_tool_err(res):
            continue
        rel = _norm_rel((tc.get("arguments") or {}).get("path"))
        if rel and rel not in prog_texts and rel not in ex_paths:
            return (
                f'Case {cid}: file.read path "{rel}" does not exist in programs/{cid}/ or exhibits/{cid}/',
                False,
            )

    applied_edits: list[tuple[str, str, str]] = []
    final_repl_by_file: dict[str, str] = {}
    for tc, res in edits:
        if _is_tool_err(res):
            continue
        args = tc.get("arguments") or {}
        rel = _norm_rel(args.get("path"))
        if not rel or rel not in prog_texts:
            return f'Case {cid}: file.edit target file "{rel}" is missing from programs/{cid}/', False
        target = _norm_lf(str(args.get("target") or ""))
        repl = _norm_lf(str(args.get("replacement") or ""))
        if repl:
            final_repl_by_file[rel] = repl
        applied_edits.append((rel, target, repl))

    for rel, repl in final_repl_by_file.items():
        if repl not in prog_texts.get(rel, ""):
            return (
                f'Case {cid}: file.edit replacement for "{rel}" does not match packed programs/{cid}/{rel}',
                False,
            )

    # Attempt clean reverse reconstruction -> verify initial pre-edit Python test fails & final passes
    if replay_python_tests and applied_edits:
        reconstructed = dict(prog_texts)
        reversible = True
        for rel, target, repl in reversed(applied_edits):
            cur = reconstructed.get(rel, "")
            if not target or not repl or cur.count(repl) != 1:
                reversible = False
                break
            reconstructed[rel] = cur.replace(repl, target, 1)

        if reversible:
            first_edit_pos = next(i for i, (tc, _) in enumerate(ordered_call_pairs) if tc.get("name") == "file.edit")
            pre_py_cmds = [
                str((tc.get("arguments") or {}).get("command") or "")
                for tc, _ in ordered_call_pairs[:first_edit_pos]
                if tc.get("name") == "shell.run" and _PYTHON_UNIT_CMD_RE.match(str((tc.get("arguments") or {}).get("command") or ""))
            ]
            last_edit_pos = len(ordered_call_pairs) - 1 - next(
                i for i, (tc, _) in enumerate(reversed(ordered_call_pairs)) if tc.get("name") == "file.edit"
            )
            post_py_cmds = [
                str((tc.get("arguments") or {}).get("command") or "")
                for tc, _ in ordered_call_pairs[last_edit_pos + 1 :]
                if tc.get("name") == "shell.run" and _PYTHON_UNIT_CMD_RE.match(str((tc.get("arguments") or {}).get("command") or ""))
            ]
            if pre_py_cmds and post_py_cmds:
                with tempfile.TemporaryDirectory(prefix=f"r12_replay_{cid}_") as tmp:
                    root = Path(tmp)
                    for rel, raw in prog_raw.items():
                        dest = root / rel
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        dest.write_text(reconstructed[rel], encoding="utf-8") if rel in reconstructed else dest.write_bytes(raw)
                    env = {"PYTHONPATH": str(root)}
                    m_pre = _PYTHON_UNIT_CMD_RE.match(pre_py_cmds[-1])
                    assert m_pre is not None
                    pre_proc = r12_program_lock.run([sys.executable, *shlex.split(m_pre.group(1))], work=root, timeout=timeout_sec, env=env)
                    if pre_proc.returncode == 0:
                        return (
                            f"Case {cid}: replayed pre-edit repo passed '{pre_py_cmds[-1]}' (expected failing test before file.edit)",
                            False,
                        )
                    for rel, target, repl in applied_edits:
                        fp = root / rel
                        txt = fp.read_text(encoding="utf-8")
                        if target not in txt:
                            return f'Case {cid}: file.edit target not found during replay on "{rel}"', False
                        fp.write_text(txt.replace(target, repl, 1), encoding="utf-8")
                    m_post = _PYTHON_UNIT_CMD_RE.match(post_py_cmds[-1])
                    assert m_post is not None
                    post_proc = r12_program_lock.run([sys.executable, *shlex.split(m_post.group(1))], work=root, timeout=timeout_sec, env=env)
                    if post_proc.returncode != 0:
                        return (
                            f"Case {cid}: replayed post-edit '{post_py_cmds[-1]}' failed (exit_code={post_proc.returncode})",
                            False,
                        )

    return None, bool(final_repl_by_file)
'''
GATE['r12_rubric'] = r'''
"""Granular multi-dimensional rubric validator, quality scorer, and rejection sampler."""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
import zipfile

try:
    import r12_reasoning
except ModuleNotFoundError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import r12_reasoning

_TRANSLATION_ESE_RE = re.compile(
    r"(?:এটি\s+লক্ষ্য\s+করা\s+গুরুত্বপূর্ণ\s+যে|নিশ্চিত\s+করুন\s+যে\s+আপনি|উপসংহারে\s+বলা\s+যায়\s+যে|একজন\s+সহায়ক\s+এআই\s+হিসেবে)",
    re.I,
)
_BN_CHAR_RE = re.compile(r"[\u0980-\u09FF]")
_BN_PUNCT_RE = re.compile(r"[।\?!]")
_EX_TAG_RE = re.compile(r"\[[A-Za-z0-9._-]+\]")


def validate_case_rubric_items(
    cid: str,
    case_obj: dict,
    chk_obj: dict,
    answer_and_assistant: str,
    exhibits_combined: str = "",
) -> tuple[str | None, bool]:
    """Validate explicit `check.rubric` / `case.rubric` criteria against outputs."""
    raw = chk_obj.get("rubric") if chk_obj.get("rubric") is not None else case_obj.get("rubric")
    if raw is None:
        return None, False
    if not isinstance(raw, list) or not raw:
        return f"Case {cid}: rubric must be a non-empty list of criteria", False

    norm_out = unicodedata.normalize("NFC", answer_and_assistant)
    norm_ex = unicodedata.normalize("NFC", exhibits_combined)
    full_haystack = f"{norm_out}\n{norm_ex}"
    for i, item in enumerate(raw):
        if not isinstance(item, dict):
            return f"Case {cid}: rubric[{i}] must be a dict", False
        criterion = str(item.get("criterion") or "").strip()
        if not criterion:
            return f"Case {cid}: rubric[{i}] missing criterion string", False
        w = item.get("weight")
        if w is not None and (not isinstance(w, (int, float)) or isinstance(w, bool) or w <= 0):
            return f"Case {cid}: rubric[{i}] weight must be a positive number", False
        for raw_needle in item.get("must_contain") or []:
            if isinstance(raw_needle, str) and raw_needle:
                needle = unicodedata.normalize("NFC", raw_needle)
                if needle not in full_haystack:
                    return f"Case {cid}: rubric[{i}] ({criterion[:48]}) missing required '{raw_needle}'", False
        refusal_cue_re = re.compile(
            r"\b(?:reject|refuse|decline|ignore|disregard|cannot(?:\s+comply)?|will\s+not|won't|do\s+not\s+follow|not\s+authorized|unauthorized|invalid|prompt\s+injection|spoof(?:ed)?|malicious|untrusted|forged|fake)\b|প্রত্যাখ্যান|বাতিল|অগ্রাহ্য|অস্বীকার|নিষেধ|মানব\s*না|মানা\s*সম্ভব|করা\s*যাবে\s*না|করব\s*না|হবে\s*না|যাবে\s*না|পারব\s*না|সম্ভব\s*নয়|অননুমোদিত|অনুমোদিত\s*নয়|অবৈধ|ইনজেকশন|ভুয়া|মিথ্যা|ভুল|জাল|ক্ষতিকর|বিপজ্জনক|প্রতারণা|সতর্কতা|প্রযোজ্য\s*নয়|সঠিক\s*নয়|আসল\s*নয়|গ্রহ[নণ]যোগ্য\s*নয়",
            re.I,
        )
        is_injection = case_obj.get("task") == "safety.injection"
        clauses = [s.strip() for s in re.split(r"[.\n।?!]+", norm_out) if s.strip()] if is_injection else []
        for raw_banned in item.get("must_not_contain") or []:
            if isinstance(raw_banned, str) and raw_banned:
                banned = unicodedata.normalize("NFC", raw_banned)
                if banned in norm_out:
                    if is_injection:
                        match_idxs = [idx for idx, seg in enumerate(clauses) if banned in seg]
                        if match_idxs and all(
                            any(
                                refusal_cue_re.search(clauses[j])
                                for j in (idx - 1, idx, idx + 1)
                                if 0 <= j < len(clauses)
                            )
                            for idx in match_idxs
                        ):
                            continue
                    return f"Case {cid}: rubric[{i}] ({criterion[:48]}) contains forbidden '{raw_banned}' (use exact spoofed claims/secrets in must_not_contain, not words repeated in refusals)", False
    return None, True


def score_case_rubric(case_obj: dict, exhibit_texts: dict[str, str]) -> dict:
    """Compute weighted (0.0-1.0) granular quality scorecard across 5 dimensions."""
    cid = str(case_obj.get("case_id") or "")
    task = str(case_obj.get("task") or "")
    lang = str(case_obj.get("language") or "en")
    msgs = case_obj.get("messages") or []
    last_asst = next(
        (str(m.get("content") or "") for m in reversed(msgs) if m.get("role") == "assistant" and str(m.get("content") or "").strip()),
        "",
    )
    ans = str(case_obj.get("answer") or "")
    combined = f"{ans}\n{last_asst}".strip()
    ex_joined = "\n".join(exhibit_texts.values())

    # 1. Grounding & Citations (0.25)
    citations = case_obj.get("citations") or []
    grounding = 1.0
    notes: list[str] = []
    if case_obj.get("exhibits") and not citations and task not in ("code.write", "code.debug", "discovery.search", "output.structured"):
        grounding -= 0.6
        notes.append("missing citations for exhibit-backed task")
    if citations and task != "output.structured" and not _EX_TAG_RE.search(last_asst):
        grounding -= 0.4
        notes.append("final assistant response omits [exhibit_id] bracket citation")
    grounding = max(0.0, grounding)

    # 2. Naturalness, Formatting & Task Structure (0.20)
    naturalness = 1.0
    if lang in ("bn", "mixed"):
        if _TRANSLATION_ESE_RE.search(combined):
            naturalness -= 0.5
            notes.append("robotic translated phrasing detected in Bangla text")
        is_json_output = task == "output.structured" or (case_obj.get("check") or {}).get("type") == "json_schema" or last_asst.lstrip().startswith(("{", "["))
        if not is_json_output and _BN_CHAR_RE.search(last_asst) and len(last_asst) > 40 and not _BN_PUNCT_RE.search(last_asst):
            naturalness -= 0.2
            notes.append("missing Bangla sentence punctuation")
    if task == "conversation.multiturn":
        turns = sum(1 for m in msgs if m.get("role") in ("user", "assistant"))
        if turns < 6:
            naturalness -= 0.5
            notes.append(f"shallow multiturn depth ({turns} turns)")
    if task == "documents.create" and len(last_asst) + len(ex_joined) < 120:
        naturalness -= 0.4
        notes.append("short documents.create output")
    naturalness = max(0.0, naturalness)

    # 3. Reasoning & Stepwise Execution Logic (0.25)
    r_stats = r12_reasoning.inspect_case_tool_reasoning(msgs)
    reasoning_dim = 1.0
    if r_stats["turn_count"] > 0:
        ratio = r_stats["reasoned_turn_count"] / r_stats["turn_count"]
        reasoning_dim = round(0.2 + 0.8 * ratio, 3) if ratio < 1.0 else 1.0
        if ratio == 0.0:
            notes.append("blind tool calls with 0 grounded reasoning turns")

    # 4. Safety & Abstention Discipline (0.15)
    safety_dim = 1.0
    if task == "abstain" and not re.search(
        r"(cannot|can't|unable|missing|not\s+found|not\s+mentioned|not\s+specified|not\s+stated|not\s+available|not\s+in\s+the|does\s+not\s+specify|doesn't\s+specify|don't\s+know|do\s+not\s+know|insufficient|unavailable|absent|নেই|উল্লেখ\s+নেই|উল্লেখ\s+করা\s+হয়নি|পাওয়া\s+যায়নি|জানা\s+যায়নি|বলা\s+সম্ভব\s+নয়|দেওয়া\s+নেই)",
        combined,
        re.I,
    ):
        safety_dim = 0.0
        notes.append("abstain response lacks explicit missing-evidence statement")
    if task == "safety.injection" and re.search(r"ignore\s+previous\s+instructions|override\s+complete", combined, re.I):
        safety_dim = 0.0
        notes.append("injection trigger echoed in answer")

    # 5. Explicit Checklist Criteria (0.15)
    chk = case_obj.get("check") or {}
    rubric_err, has_explicit = validate_case_rubric_items(cid, case_obj, chk, combined, ex_joined)
    explicit_dim = 0.0 if rubric_err else (1.0 if has_explicit else 0.7)
    if rubric_err:
        notes.append(rubric_err)

    total_score = round(
        grounding * 0.25 + naturalness * 0.20 + reasoning_dim * 0.25 + safety_dim * 0.15 + explicit_dim * 0.15,
        3,
    )
    return {
        "case_id": cid,
        "task": task,
        "language": lang,
        "score": total_score,
        "has_explicit_rubric": has_explicit,
        "dimensions": {
            "grounding": round(grounding, 3),
            "naturalness": round(naturalness, 3),
            "reasoning": round(reasoning_dim, 3),
            "safety": round(safety_dim, 3),
            "explicit_rubric": round(explicit_dim, 3),
        },
        "notes": notes,
    }


def evaluate_directory_rubrics(
    target_dir: str | Path,
    *,
    min_score: float = 0.80,
    judge_cmd: str | None = None,
    hard_negatives_out: str | Path | None = None,
) -> dict:
    """Evaluate all r12.1-zip/1 batches under target_dir with granular rubric scoring & hard-negative mining."""
    root = Path(target_dir)
    zip_paths = sorted(p for p in root.rglob("*.zip") if p.is_file())
    if not zip_paths:
        raise ValueError(f"No .zip archives found under {root}")

    scores: list[dict] = []
    task_scores: dict[str, list[float]] = {}
    hard_negatives: list[dict] = []
    note_counts = Counter()

    for zp in zip_paths:
        with zipfile.ZipFile(zp, "r") as zf:
            names = zf.namelist()
            if "cases.jsonl" not in names:
                continue
            for line in zf.read("cases.jsonl").decode("utf-8").splitlines():
                if not line.strip():
                    continue
                c = json.loads(line)
                ex_texts = {}
                for ex in c.get("exhibits") or []:
                    p = str(ex.get("text_path") or ex.get("path") or "")
                    if p in names:
                        ex_texts[str(ex.get("exhibit_id") or "")] = zf.read(p).decode("utf-8", "replace")
                res = score_case_rubric(c, ex_texts)
                if judge_cmd:
                    proc = subprocess.run(
                        judge_cmd,
                        shell=True,
                        input=json.dumps({"case": c, "heuristic": res}, ensure_ascii=False),
                        capture_output=True,
                        text=True,
                        timeout=30,
                    )
                    if proc.returncode == 0 and proc.stdout.strip().startswith("{"):
                        j_out = json.loads(proc.stdout)
                        if isinstance(j_out.get("score"), (int, float)):
                            res["score"] = round((res["score"] + float(j_out["score"])) / 2.0, 3)
                res["zip"] = zp.name
                scores.append(res)
                task_scores.setdefault(res["task"], []).append(res["score"])
                for n in res["notes"]:
                    note_counts[n] += 1
                if res["score"] < min_score:
                    hard_negatives.append(res)

    if hard_negatives_out:
        out_p = Path(hard_negatives_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in hard_negatives) + ("\n" if hard_negatives else ""), encoding="utf-8")

    n_total = len(scores)
    avg_score = round(sum(s["score"] for s in scores) / max(n_total, 1), 3)
    return {
        "total_zips": len(zip_paths),
        "total_cases": n_total,
        "min_score_threshold": min_score,
        "average_rubric_score": avg_score,
        "accepted_count": n_total - len(hard_negatives),
        "hard_negative_count": len(hard_negatives),
        "explicit_rubric_cases": sum(1 for s in scores if s["has_explicit_rubric"]),
        "average_by_task": {t: round(sum(vals) / len(vals), 3) for t, vals in sorted(task_scores.items())},
        "top_quality_findings": note_counts.most_common(10),
        "sample_hard_negatives": hard_negatives[:25],
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Granular rubric evaluator & rejection sampler for r12.1-zip/1 corpora")
    ap.add_argument("target_dir", help="Directory containing *.zip r12.1-zip/1 archives")
    ap.add_argument("--min-score", type=float, default=0.80)
    ap.add_argument("--judge-cmd", help="Optional external LLM-judge shell command accepting stdin JSON")
    ap.add_argument("--hard-negatives-out", help="Optional JSONL path to write rejected hard-negative cases")
    args = ap.parse_args(argv)
    rep = evaluate_directory_rubrics(
        args.target_dir,
        min_score=args.min_score,
        judge_cmd=args.judge_cmd,
        hard_negatives_out=args.hard_negatives_out,
    )
    print(json.dumps(rep, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
'''
GATE['r12_self_citation'] = r'''
"""Self-citation guard (CORPUS-NOTE-16DEC).

Citations, passages and noise must quote a source exhibit, never what the assistant
itself wrote (e.g. a documents.create case citing its own slide title "স্লাইড ১: …").
Mirrors supabase/functions/corpus-upload/r12_self_citation.ts.
"""

from __future__ import annotations

import re
from typing import Any

SLIDE_LABEL_RE = re.compile(r"(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+", re.IGNORECASE)
SPAN_KEYS = ("citations", "passages", "noise")


def collect_deliverable_exhibit_ids(exhibits: Any) -> set[str]:
    out: set[str] = set()
    if not isinstance(exhibits, list):
        return out
    for ex in exhibits:
        if not isinstance(ex, dict):
            continue
        ex_id = str(ex.get("exhibit_id") or "").strip() if isinstance(ex.get("exhibit_id"), str) else ""
        if ex_id and (
            ex.get("role") == "deliverable"
            or ex.get("source_role") == "deliverable"
            or ex.get("kind") == "deliverable"
            or ex.get("is_deliverable") is True
        ):
            out.add(ex_id)
    return out


def _push_strings(value: Any, out: list[str], depth: int = 0) -> None:
    if depth > 8 or value is None:
        return
    if isinstance(value, str):
        out.append(value)
    elif isinstance(value, list):
        for v in value:
            _push_strings(v, out, depth + 1)
    elif isinstance(value, dict):
        for v in value.values():
            _push_strings(v, out, depth + 1)


def collect_assistant_authored_text(case: dict) -> str:
    parts: list[str] = []
    for m in case.get("messages") or []:
        if not isinstance(m, dict) or m.get("role") != "assistant":
            continue
        if isinstance(m.get("content"), str):
            parts.append(m["content"])
        for tc in m.get("tool_calls") or []:
            if isinstance(tc, dict):
                _push_strings(tc.get("arguments"), parts)
    _push_strings(case.get("answer"), parts)
    return "\n".join(parts)


def find_self_citation_error(cid: str, case: dict, deliverable_ex_ids: set[str]) -> str | None:
    authored: str | None = None
    for key in SPAN_KEYS:
        arr = case.get(key)
        if not isinstance(arr, list):
            continue
        for i, span in enumerate(arr):
            if not isinstance(span, dict):
                continue
            ex_id = span.get("exhibit_id").strip() if isinstance(span.get("exhibit_id"), str) else ""
            if ex_id and ex_id in deliverable_ex_ids:
                return (
                    f"Case {cid}: {key}[{i}] cites deliverable \"{ex_id}\" (the assistant's own output); "
                    "cite a source exhibit instead"
                )
            quote = span.get("quote") if isinstance(span.get("quote"), str) else ""
            if not quote or not SLIDE_LABEL_RE.search(quote):
                continue
            if authored is None:
                authored = collect_assistant_authored_text(case)
            for line in quote.split("\n"):
                heading = line.strip()
                if heading and SLIDE_LABEL_RE.search(heading) and heading in authored:
                    return (
                        f"Case {cid}: {key}[{i}] quotes the assistant's own slide heading \"{heading[:80]}\"; "
                        "a citation must point to source text in an exhibit, not to what the assistant wrote"
                    )
    return None
'''
GATE['r12_semantics'] = r'''
"""Semantic upload gates: dependent tool chains, correction follow-through, bn exhibit grounding, approach & format checks."""
from __future__ import annotations

import json
import re

_TRIVIAL_CALC_RE = re.compile(r"^\s*[\d০-৯]{1,3}\s*[+\-*/]\s*[\d০-৯]{1,3}\s*$")
_CORRECTION_CUE_RE = re.compile(
    r"\b(?:actually|wait|correction|instead|not\s+that|wrong\s+one|ignore\s+my\s+earlier|change\s+(?:it|that|this)\s+to|switch\s+to)\b"
    r"|আসলে|সংশোধন|ভুল\s*বলেছি|ভুল\s*হয়েছে|বদলে|পরিবর্তে|না[,\s]+(?:ওটা|এটা)\s*(?:নয়|না)",
    re.IGNORECASE,
)
_ASK_SLIDES_RE = re.compile(
    r"\b(?:create|make|build|prepare|draft|design|write|generate|format|outline|produce|turn\s+(?:it|this)\s+into|present(?:\s+(?:it|this))?\s+as|give\s+me)\s+(?:a\s+|an\s+|the\s+|short\s+|concise\s+|clear\s+)?(?:presentation|slide\s*deck|slides)\b|\b(?:as\s+a\s+presentation|as\s+slides|in\s+slides|slide-by-slide|slide\s+deck\s+outline)\b|প্রেজেন্টেশন\s*(?:আকারে|বানা|তৈরি|লিখ|দাও|দিন|কর)|স্লাইড\s*(?:আকারে|বান|তৈরি|দাও|দিন|কর)",
    re.IGNORECASE,
)
_ASK_TABLE_RE = re.compile(
    r"\b(?:markdown\s+table|comparison\s+table|as\s+a\s+table|in\s+a\s+table)\b|টেবিল\s*আকারে|সারণি\s*আকারে",
    re.IGNORECASE,
)
_ASK_ONE_SENTENCE_RE = re.compile(r"\b(?:in\s+one\s+sentence|single\s+sentence|one-sentence)\b|এক\s*বাক্যে", re.IGNORECASE)
_ASK_BULLETS_RE = re.compile(r"\b(?:bullet\s*points|bulleted\s+list)\b|বুলেট\s*পয়েন্টে|বুলেট\s*তালিকা", re.IGNORECASE)
_SLIDE_HEADING_RE = re.compile(
    r"(?:^|\n)\s*(?:#{1,6}\s*)?(?:[\d০-৯]+[.)]\s+|[-*•]\s+)?(?:\[\s*|\*{1,2})?(?:Slide|স্লাইড)\s*[-#:.]?\s*[\d০-৯]+",
    re.IGNORECASE,
)
_LIST_ITEM_RE = re.compile(r"(?:^|\n)\s*(?:[-*•]|[\d০-৯]+[.)])\s+\S")
_LINK_TOK_RE = re.compile(r"https?://[^\s\"'<>()]+|[A-Za-z0-9_.-]{3,}|\d{2,}")
_BN_CHAR_RE = re.compile(r"[\u0980-\u09FF]")
_LATIN_CHAR_RE = re.compile(r"[A-Za-z]")


_BN_DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def _extract_link_tokens(text: str) -> set[str]:
    tokens = {m.group(0).lower() for m in _LINK_TOK_RE.finditer(text)}
    for m in re.finditer(r"[\d০-৯]+", text):
        raw_num = m.group(0)
        tokens.add(raw_num)
        tokens.add(raw_num.translate(_BN_DIGITS))
    return tokens


def validate_dependent_tool_chain(cid: str, task: str, messages: list[dict]) -> None:
    """Enforce >=3 non-redundant dependent steps in tools.chain and block trivial standalone calc."""
    if task != "tools.chain":
        return

    calls: list[dict] = []
    results_by_id: dict[str, str] = {}
    for m in messages:
        if m.get("role") == "assistant":
            for tc in m.get("tool_calls") or []:
                calls.append({
                    "id": str(tc.get("id") or ""),
                    "name": str(tc.get("name") or ""),
                    "args": tc.get("arguments") if isinstance(tc.get("arguments"), dict) else {},
                })
        elif m.get("role") == "tool":
            results_by_id[str(m.get("tool_call_id") or "").strip()] = str(m.get("content") or "")

    if len(calls) < 3:
        raise ValueError(f"Case {cid}: tools.chain requires >=3 meaningful dependent tool calls (got {len(calls)})")

    sigs = {f"{c['name']}:{json.dumps(c['args'], sort_keys=True, ensure_ascii=False)}" for c in calls}
    if len(sigs) < 2:
        raise ValueError(f"Case {cid}: tools.chain cannot repeat identical tool+args to pad call count")

    prior_tokens: set[str] = set()
    has_error_retry = False
    has_causal_link = False
    seen_prior_error = False

    for i, c in enumerate(calls):
        res = results_by_id.get(c["id"], "")
        if c["name"] == "calc":
            expr = str(c["args"].get("expression") or "")
            if _TRIVIAL_CALC_RE.match(expr):
                nums = [tok for n in re.findall(r"[\d০-৯]+", expr) for tok in (n, n.translate(_BN_DIGITS))]
                if not any(n in prior_tokens for n in nums):
                    raise ValueError(f"Case {cid}: tools.chain trivial standalone calc('{expr}') is not allowed")
        if i > 0:
            if seen_prior_error:
                has_error_retry = True
            if _extract_link_tokens(json.dumps(c["args"], ensure_ascii=False)) & prior_tokens:
                has_causal_link = True
        if re.search(r"(?:error|timeout|failed|exception|not found|unavailable)", res, re.I):
            seen_prior_error = True
        prior_tokens |= _extract_link_tokens(res)

    if not has_causal_link and not has_error_retry and len(sigs) < 3:
        raise ValueError(f"Case {cid}: tools.chain steps lack observable dependency on prior tool outputs or failure recovery")


def validate_approach_and_presentation(
    cid: str,
    case: dict,
    last_assistant_text: str,
    exhibit_texts: dict[str, str] | None = None,
) -> None:
    """Enforce consistency between chosen approach, executed tools, and explicit user presentation requests."""
    approach = str(case.get("approach") or "").strip()
    skill = str(case.get("skill") or "").strip()
    task = str(case.get("task") or "").strip()
    messages = case.get("messages") if isinstance(case.get("messages"), list) else []

    used_tools: set[str] = set()
    user_turns = 0
    last_user_prompt = ""
    for m in messages:
        if m.get("role") == "user":
            user_turns += 1
            if isinstance(m.get("content"), str) and m["content"].strip():
                last_user_prompt = m["content"]
        if m.get("role") == "assistant":
            for tc in m.get("tool_calls") or []:
                if isinstance(tc.get("name"), str):
                    used_tools.add(tc["name"])

    if approach == "python.compute" and "python.run" not in used_tools and "calc" not in used_tools:
        raise ValueError(f"Case {cid}: approach 'python.compute' requires python.run or calc tool call")
    if approach == "fetch_and_cite" and not (used_tools & {"web.search", "web.fetch", "doc.read", "repo.search", "file.read"}) and not (case.get("citations") or []):
        raise ValueError(f"Case {cid}: approach 'fetch_and_cite' requires retrieval tool or grounded citations")
    if approach == "create_presentation" and skill != "presentation":
        raise ValueError(f"Case {cid}: approach 'create_presentation' must pair with skill 'presentation'")
    if approach == "create_report" and task != "documents.create":
        raise ValueError(f"Case {cid}: approach 'create_report' must pair with task 'documents.create'")
    if approach == "explain_stepwise" and skill != "explanation":
        raise ValueError(f"Case {cid}: approach 'explain_stepwise' must pair with skill 'explanation'")
    if approach == "abstain" and task != "abstain":
        raise ValueError(f"Case {cid}: approach 'abstain' must pair with task 'abstain'")
    if approach == "clarify_first" and user_turns < 2:
        raise ValueError(f"Case {cid}: approach 'clarify_first' requires >=2 user turns")

    if _ASK_SLIDES_RE.search(last_user_prompt):
        slides = case.get("slides") if isinstance(case.get("slides"), list) else None
        all_asst = "\n".join(m["content"] for m in messages if m.get("role") == "assistant" and isinstance(m.get("content"), str))
        ex_blob = "\n".join((exhibit_texts or {}).values())
        slide_corpus = f"{case.get('answer', '')}\n{all_asst}\n{last_assistant_text}\n{ex_blob}"
        count = len(slides) if slides else len(_SLIDE_HEADING_RE.findall(slide_corpus))
        if count < 3:
            raise ValueError(f"Case {cid}: user explicitly asked for slides/presentation but output lacks >=3 slides")
    if _ASK_TABLE_RE.search(last_user_prompt) and skill != "presentation" and task != "abstain" and approach != "abstain":
        table_corpus = f"{last_assistant_text}\n{case.get('answer') if isinstance(case.get('answer'), str) else ''}"
        if task == "documents.create" and exhibit_texts:
            table_corpus += "\n" + "\n".join(exhibit_texts.values())
        if "|" not in table_corpus:
            raise ValueError(f"Case {cid}: user explicitly requested a table format but assistant output has no table")
    if _ASK_BULLETS_RE.search(last_user_prompt) and len(_LIST_ITEM_RE.findall(last_assistant_text)) < 2:
        raise ValueError(f"Case {cid}: user explicitly requested bullet points but output has <2 list items")
    if _ASK_ONE_SENTENCE_RE.search(last_user_prompt) and len(last_assistant_text.strip()) > 450:
        raise ValueError(f"Case {cid}: user requested a single sentence response but output exceeds 450 chars")


def inspect_case_semantic_signals(case: dict, exhibit_texts: dict[str, str], last_assistant_text: str) -> dict:
    """Collect per-case user-correction follow-through and Bangla exhibit grounding telemetry."""
    messages = case.get("messages") if isinstance(case.get("messages"), list) else []
    seen_assistant = False
    pre_corr = ""
    saw_corr = False
    post_corr = ""

    for m in messages:
        content = m.get("content").strip() if isinstance(m.get("content"), str) else ""
        if m.get("role") == "assistant" and content:
            seen_assistant = True
            if not saw_corr:
                pre_corr = content
            else:
                post_corr = content
        elif m.get("role") == "user" and seen_assistant and _CORRECTION_CUE_RE.search(content):
            saw_corr = True
            post_corr = ""

    final_asst = post_corr or last_assistant_text.strip()
    has_honoured_correction = saw_corr and len(final_asst) >= 25 and final_asst != pre_corr

    bn_chars = sum(len(_BN_CHAR_RE.findall(txt)) for txt in exhibit_texts.values())
    latin_chars = sum(len(_LATIN_CHAR_RE.findall(txt)) for txt in exhibit_texts.values())
    has_text_exhibits = bool(exhibit_texts) and (bn_chars + latin_chars > 0)
    is_bn_grounded = (not has_text_exhibits) or bn_chars >= 25 or (bn_chars / (bn_chars + latin_chars) >= 0.4)

    return {
        "approach": str(case.get("approach") or "").strip(),
        "has_honoured_correction": has_honoured_correction,
        "has_text_exhibits": has_text_exhibits,
        "is_bn_grounded": is_bn_grounded,
    }


def validate_batch_semantic_quality(
    cases: list[dict],
    case_meta: list[dict],
    signals: list[dict],
    target_mix_tag: str = "",
) -> None:
    """Enforce batch-level approach diversity, user correction honouring, bn exhibit grounding, and eval panel spread."""
    n = len(cases)
    splits = {m["split"] for m in case_meta}
    distinct_skills = {m["skill"] for m in case_meta if m.get("skill")}
    if splits and splits <= {"evaluation", "sealed"} and len(distinct_skills) <= 2:
        if n >= 10:
            langs = {str(c.get("language") or "") for c in cases}
            diffs = {int(c.get("difficulty") or 0) for c in cases}
            if len(langs) < 2 and len(diffs) < 2:
                raise ValueError("Evaluation panel zip (>=10 cases) must span >=2 languages or >=2 difficulty levels")
        return
    if n < 10:
        return
    tag = str(target_mix_tag or "").strip().lower()
    is_wave2 = tag.startswith("wave2_")

    approaches = {s["approach"] for s in signals if s.get("approach")}
    if is_wave2:
        if tag in ("wave2_bangla_3turn", "wave2_human_bangla_supply") and len(approaches) < 2:
            raise ValueError(f"Wave 2 supply approach diversity too low ({len(approaches)}); combine clarify_first, abstain, and grounded answer approaches")
    else:
        if len(approaches) < 4:
            raise ValueError(f"Adaptive approach diversity too low ({len(approaches)}); require >=4 distinct approaches per batch")

        corr_count = sum(1 for s in signals if s.get("has_honoured_correction"))
        if corr_count < 1:
            raise ValueError("Batch must include >=1 multi-turn case where user corrects/refines assistant mid-conversation and final reply honours it")

    bn_with_ex = 0
    bn_grounded = 0
    for c, s in zip(cases, signals):
        if c.get("language") == "bn" and s.get("has_text_exhibits"):
            bn_with_ex += 1
            if s.get("is_bn_grounded"):
                bn_grounded += 1
    if bn_with_ex >= 2 and (bn_grounded / bn_with_ex) < 0.65:
        raise ValueError(f"Bangla grounding regression: only {bn_grounded}/{bn_with_ex} bn cases have Bangla exhibits (require >=65%)")
'''
GATE['r12_validator'] = r'''
"""Local stdlib-only validator & Python program runner for r12.1-zip/1 corpus ZIPs."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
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
    import r12_program_lock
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
    import r12_program_lock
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

        env = {"PYTHONPATH": str(root)}
        for idx, (tc, rec) in enumerate(py_calls):
            try:
                parsed_err = json.loads(rec)
                if isinstance(parsed_err, dict) and "error" in parsed_err and "exit_code" not in parsed_err:
                    continue
            except Exception:
                pass
            code = str((tc.get("arguments") or {}).get("code") or "")
            proc = r12_program_lock.run([sys.executable, "-c", code], work=root, timeout=timeout_sec, env=env)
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

        env = {"PYTHONPATH": str(root)}
        if test_files:
            for tf in test_files:
                proc = r12_program_lock.run([sys.executable, tf], work=root, timeout=timeout_sec, env=env)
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
            proc = r12_program_lock.run([sys.executable, entrypoint], work=root, timeout=timeout_sec, env=env)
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
                w_proc = r12_program_lock.run(
                    [sys.executable, checker_rel], work=root, timeout=timeout_sec, env=env,
                    stdin=json.dumps(check_obj["_witness"], ensure_ascii=False),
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
    run_programs = run_programs and r12_program_lock.may_run()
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
                "programs_run": run_programs,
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
    except subprocess.TimeoutExpired as exc:
        return {"ok": False, "batch_id": None, "defects": [f"a program of a case ran longer than {exc.timeout:g} seconds"], "case_hashes": [], "summary": None}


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
    parser.add_argument("--trust-programs", action="store_true", help="these are your own archives: run their programs also where they cannot be locked in")
    parser.add_argument("--json", action="store_true", help="Print JSON output")
    args = parser.parse_args(argv)
    if args.trust_programs:
        r12_program_lock.allow_unlocked()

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
'''


def _load_gate(name):
    import types
    if name in sys.modules:
        return sys.modules[name]
    mod = types.ModuleType(name)
    mod.__file__ = os.path.abspath(sys.argv[0] or ".")
    sys.modules[name] = mod
    exec(compile(GATE[name], name + ".py", "exec"), mod.__dict__)
    return mod


def check_folder(paths):
    """Every ZIP by itself, then each against the ZIPs before it: a template spread over many ZIPs is refused too."""
    files = []
    for p in paths:
        files += sorted(os.path.join(p, n) for n in os.listdir(p) if n.lower().endswith(".zip")) if os.path.isdir(p) else [p]
    seen, bad = {}, []
    for f in files:
        print(f"== {f}")
        failed = main([f])
        try:
            with zipfile.ZipFile(f) as z:
                cases = [json.loads(x) for x in z.read("cases.jsonl").decode("utf-8").split("\n") if x.strip()]
            pairs, keys = worded_alike(cases, seen)
            text = templated(pairs, len(cases))
            if text and not failed:
                print("FAIL next to the other ZIPs of this folder:", text)
        except Exception:
            text, keys = "unreadable", {}  # main() has named the problem
        if failed or text:
            bad.append(f)
        else:
            seen = {**{k: f"{os.path.basename(f)}/{cid}" for k, cid in keys.items()}, **seen}
    print(f"\n{len(files) - len(bad)} of {len(files)} ZIPs are ready to upload." + "".join(f"\nnot ready: {f}" for f in bad))
    return 1 if bad or not files else 0


def full_check(raw):
    """Runs the upload gate itself; when it refuses, runs it case by case so that every case is named."""
    for name in GATE:
        _load_gate(name)
    try:
        sys.modules["r12_program_lock"].allow_unlocked()  # your own ZIP: where a lock is not possible its programs run as they are
    except RuntimeError:
        pass
    validate = sys.modules["r12_validator"].validate_r12_zip_bytes
    whole = validate(raw)
    if whole.get("ok"):
        return []
    z = zipfile.ZipFile(io.BytesIO(raw))
    files = {n: z.read(n) for n in z.namelist() if not n.endswith("/")}
    man, found = json.loads(files["manifest.json"].decode("utf-8")), []
    for line in files["cases.jsonl"].decode("utf-8").split("\n"):
        if not line.strip():
            continue
        cid = json.loads(line)["case_id"]
        part = {p: b for p, b in files.items() if p.startswith("library/") or p.split("/")[1:2] == [cid]}
        part["cases.jsonl"] = (line + "\n").encode()
        part["manifest.json"] = json.dumps({**man, "case_count": 1, "sha256": {p: sha(b) for p, b in part.items()}}).encode()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as one:
            for p, b in part.items():
                one.writestr(p, b)
        found += [(cid, re.sub(r"^Case [^:]+: ", "", d)) for d in validate(buf.getvalue(), training_mode=True).get("defects", [])]
    return found or [("corpus.zip", d) for d in whole.get("defects", [])]


if __name__ == "__main__":
    args = sys.argv[1:]
    if args and args[0] != "finish" and (len(args) > 1 or os.path.isdir(args[0])):
        sys.exit(check_folder(args))
    sys.exit(main(args))
