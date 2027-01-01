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


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
