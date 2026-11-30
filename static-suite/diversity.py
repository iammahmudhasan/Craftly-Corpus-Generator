"""Static V21 case diversity gate. Inputs are from the caller's bounded, verified ZIP reader.

Use assess_archive(..., mode="check") for a snapshot, "admit" for a serialized
check-and-insert, or "baseline" to fingerprint historical holdings (including
duplicates). Use a single local SQLite database for the whole storage namespace.
Role pairs are SHA-256 of canonical visible input and target, supplied by the caller.
This module does not read arbitrary ZIP paths, run submitted code, or certify meaning.
"""
from __future__ import annotations

import hashlib
import heapq
import json
import re
import sqlite3
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from corpus_coverage import ensure_schema, record_cases

POLICY = "v21-static-case-diversity/2"
HEX = re.compile(r"[0-9a-f]{64}\Z")
LINKS = {"equivalent_request", "decisive_change", "placebo", "missing_evidence",
         "mechanism_transfer", "translation"}
# Exact spelling, whitespace and Unicode remain significant within these spans.
QUOTED = re.compile(r"```.*?```|`[^`]*`|\"[^\"\n]*\"|“[^”]*”|‘[^’]*’|(?<!\w)'[^'\n]+'(?!\w)", re.S)
COPY = re.compile(r"\b(verbatim|case[- ]sensitive|exact[- ]copy|copy exactly|exactly as|literal|"
                  r"return exactly|reply exactly|write exactly|output exactly|repeat exactly)\b"
                  r"|হুবহু|অবিকল|অক্ষরে অক্ষরে|যেমন আছে", re.I)
# Preserve scientific symbols and mixed-case identifiers even in prose.
IDENTIFIER = re.compile(r"\b\w*[A-Z]\w*\b")
DIGITS = re.compile(r"\d+")
SKETCH_SIZE = 80
BINS = 16
WITNESSES_PER_CASE = 3


def _dump(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _sha(value):
    return hashlib.sha256(value).hexdigest()


def _digest(value):
    return _sha(_dump(value).encode())


def _norm(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def _normalized_turn(text, literals):
    # Never allow punctuation repair or Unicode/case changes in protected spans
    # to turn a legitimate exact-content contrast into a hard duplicate verdict.
    if COPY.search(text):
        return [["verbatim-turn", text]]
    spans = [m.span() for m in QUOTED.finditer(text)]
    for m in IDENTIFIER.finditer(text):
        token = m.group()
        if len(token) == 1 or not token.istitle() or any(c.isdigit() for c in token):
            spans.append(m.span())
    for literal in literals:
        start = text.find(literal)
        while start >= 0:
            spans.append((start, start + len(literal)))
            start = text.find(literal, start + len(literal))
    merged = []
    for lo, hi in sorted(spans):
        if merged and lo < merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], hi)
        else:
            merged.append([lo, hi])
    # Preserve delimiters between protected and plain segments.
    out = []
    end = 0
    for lo, hi in merged:
        if end < lo:
            out.append(["prose", _normalized_piece(text[end:lo])])
        out.append(["verbatim", text[lo:hi]])
        end = hi
    if end < len(text):
        out.append(["prose", _normalized_piece(text[end:])])
    if out and out[0][0] == "prose":
        out[0][1] = out[0][1].lstrip()
    if out and out[-1][0] == "prose":
        out[-1][1] = out[-1][1].rstrip()
    return [item for item in out if item[1]]


def _normalized_piece(text):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", text).casefold())


def _tokens(text):
    word = []
    for ch in unicodedata.normalize("NFC", text).casefold():
        category = unicodedata.category(ch)
        if category[0] in "LMN":
            word.append(ch)
        else:
            if word:
                yield DIGITS.sub("#", "".join(word))
                word.clear()
            if category == "Sm" or ch in "%+-*/":
                yield ch
    if word:
        yield DIGITS.sub("#", "".join(word))


def _short_hash(data):
    return int.from_bytes(hashlib.blake2b(data.encode(), digest_size=8).digest(), "big")


def _sketch(texts):
    # Bounded bottom-k sample of word bigrams. No synthetic boundary bigrams.
    # Chunk processing bounds auxiliary memory on a large legitimate exhibit.
    sample = set()
    token_count = 0
    for text in texts:
        previous = None
        found_pair = False
        for token in _tokens(text):
            token_count += 1
            if previous is not None:
                sample.add(_short_hash(previous + "\0" + token))
                found_pair = True
            previous = token
            if len(sample) >= SKETCH_SIZE * 3:
                sample = set(heapq.nsmallest(SKETCH_SIZE, sample))
        if previous is not None and not found_pair:
            sample.add(_short_hash("\0" + previous))
    return sorted(sample)[:SKETCH_SIZE], token_count


def _keys(view):
    keys = []
    for name in ("user", "sources", "work", "mechanism"):
        sketch = view[name]
        if not sketch:
            continue
        # Pair minima in adjacent hash partitions. This is approximate retrieval.
        minima = {}
        for hashed in sketch:
            minima.setdefault(hashed % BINS, hashed)
        ordered = sorted(minima.items())
        for i, (slot, hashed) in enumerate(ordered):
            next_slot, next_hash = ordered[(i + 1) % len(ordered)]
            keys.append(f"{name}:{slot}:{hashed:x}:{next_slot}:{next_hash:x}")
        keys.append(name + ":all:" + _digest(sketch))
    return keys


def _similarity(left, right):
    if not left or not right:
        return 0.0
    # Both bottom-k samples are complete through the smaller cut-off.
    limit = min(left[-1] if len(left) == SKETCH_SIZE else 1 << 64,
                right[-1] if len(right) == SKETCH_SIZE else 1 << 64)
    a = {v for v in left if v <= limit}
    b = {v for v in right if v <= limit}
    return len(a & b) / max(1, len(a | b))


@dataclass
class _Case:
    cid: str
    root: str
    primary: bool
    family: str
    raw: str
    normalized: str
    view: dict
    keys: list


def _case(case, members):
    cid = case["id"]
    parent = case["parent_case_id"]
    messages = case["messages"]
    if not isinstance(messages, list) or not messages:
        raise ValueError(f"missing conversation in {cid}")
    for i, message in enumerate(messages):
        if (not isinstance(message, dict) or message.get("role") != ("user", "assistant")[i % 2]
                or not isinstance(message.get("content"), str) or not message["content"].strip()):
            raise ValueError(f"invalid conversation in {cid}")
    # Earlier assistant responses may carry facts the final user turn relies on.
    # Changing the final target is never a new input.
    visible = messages[:-1] if messages[-1]["role"] == "assistant" else messages
    turns = [m["content"] for m in visible if m["role"] == "user"]
    literals = set()
    mechanism_texts = []
    if case.get("ledger_path") is not None:
        ledger = json.loads(members[case["ledger_path"]])
        literals.update(o["clause"] for o in ledger.get("obligations", [])
                        if o.get("kind") == "exact_content" and isinstance(o.get("clause"), str) and o["clause"])
        mechanism_texts.extend(o["slot"] for o in ledger.get("obligations", [])
                               if isinstance(o.get("slot"), str))
    if case.get("checks_path"):
        checks = json.loads(members[case["checks_path"]])
        contracts = checks.get("claim_contracts", [])
        if not isinstance(contracts, list):
            contracts = []
        for contract in contracts:
            if not isinstance(contract, dict):
                continue
            estimand = contract.get("estimand")
            values = [contract.get("observable")]
            if isinstance(estimand, dict):
                values.append(estimand.get("estimator"))
            transforms = contract.get("transforms")
            if isinstance(transforms, list):
                for transform in transforms:
                    if isinstance(transform, dict):
                        values.extend((transform.get("name"), transform.get("rule")))
            mechanism_texts.extend(value for value in values if isinstance(value, str))
    docs, source_texts = [], []
    for exhibit in case["exhibits"]:
        data = members[exhibit["path"]]
        digest = _sha(data)
        if digest != exhibit["sha256"]:
            raise ValueError(f"exhibit digest mismatch in {cid}: {exhibit['id']}")
        # The ID binding and visibility/authority distinguish different operative
        # packets. File paths and author-supplied situation labels do not.
        docs.append([exhibit["id"], digest, exhibit.get("authority"), exhibit.get("first_visible_turn"),
                     exhibit.get("title"), exhibit.get("kind")])
        try:
            source_texts.append(data.decode("utf-8"))
        except UnicodeDecodeError:
            pass  # Binary evidence still participates in exact identity.
    docs.sort(key=_dump)
    raw = _digest([[[m["role"], m["content"]] for m in visible], docs])
    normalized = _digest([[[m["role"], _normalized_turn(m["content"], literals)] for m in visible], docs])
    workspace = case.get("workplace") or {}
    request, number_words = _sketch(turns)
    evidence, source_words = _sketch(source_texts)
    work, work_words = _sketch(str(workspace.get(k, "")) for k in ("trigger", "needed_deliverable", "next_use"))
    context, _ = _sketch(m["content"] for m in visible if m["role"] == "assistant")
    mechanism, _ = _sketch(mechanism_texts)
    view = {"mechanism": mechanism, "user": request, "sources": evidence, "work": work, "history": context, "user_words": number_words,
            "source_words": source_words, "work_words": work_words, "exhibit_count": len(docs),
            "source_bytes": sorted(d[1] for d in docs)}
    return _Case(cid, parent or cid, parent is None, _norm(case["family"]), raw, normalized, view, _keys(view))


def _near(a, b):
    q = _similarity(a["user"], b["user"])
    s = _similarity(a["sources"], b["sources"])
    w = _similarity(a["work"], b["work"])
    h = _similarity(a["history"], b["history"])
    m = _similarity(a["mechanism"], b["mechanism"])
    same_docs = bool(a["source_bytes"]) and a["source_bytes"] == b["source_bytes"]
    sources_present = bool(a["exhibit_count"] or b["exhibit_count"])
    long_question = min(a["user_words"], b["user_words"]) >= 8
    work_specific = min(a["work_words"], b["work_words"]) >= 7 and w >= .60
    substantial_source = min(a["source_words"], b["source_words"]) >= 8
    reason = None
    if sources_present:
        if (same_docs or (substantial_source and s >= .68)) and (q >= .39 or work_specific):
            reason = "similar request or workflow and overlapping source content"
        elif q >= .69 and long_question and (s >= .28 or work_specific or h >= .64):
            reason = "substantial request overlap corroborated by workflow, history or exhibits"
    elif q >= .68 and (long_question or work_specific or
                       (not (a["history"] or b["history"]) and q >= .95 and
                        min(a["user_words"], b["user_words"]) >= 2)):
        reason = "matching self-contained request wording or numeric template"
    elif q >= .40 and work_specific:
        reason = "similar self-contained request and corroborating workflow"
    if (not reason and m >= .72 and min(len(a["mechanism"]), len(b["mechanism"])) >= 7
            and (q >= .17 or (substantial_source and s >= .24) or work_specific)):
        reason = "repeated obligation slots, observables or estimators corroborated by request, workflow or sources"
    if reason:
        return {"reason": reason, "user_bigram_jaccard": round(q, 4), "source_bigram_jaccard": round(s, 4),
                "workflow_bigram_jaccard": round(w, 4), "history_bigram_jaccard": round(h, 4),
                "mechanism_bigram_jaccard": round(m, 4), "same_exhibit_bytes": same_docs}
    return None


_DDL = (
    "CREATE TABLE IF NOT EXISTS div_meta(policy TEXT PRIMARY KEY)",
    """CREATE TABLE IF NOT EXISTS div_archives(
       batch TEXT PRIMARY KEY, sha TEXT NOT NULL UNIQUE, projection TEXT NOT NULL, mode TEXT NOT NULL,
       decision TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS div_cases(
       cid TEXT PRIMARY KEY, batch TEXT NOT NULL REFERENCES div_archives(batch), root TEXT NOT NULL,
       is_root INTEGER NOT NULL, family TEXT NOT NULL, raw TEXT NOT NULL, norm TEXT NOT NULL, view TEXT NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS div_raw ON div_cases(raw)",
    "CREATE INDEX IF NOT EXISTS div_norm ON div_cases(norm)",
    """CREATE TABLE IF NOT EXISTS div_keys(
       key TEXT NOT NULL, cid TEXT NOT NULL REFERENCES div_cases(cid), PRIMARY KEY(key,cid)) WITHOUT ROWID""",
    """CREATE TABLE IF NOT EXISTS div_roles(
       input TEXT NOT NULL, target TEXT NOT NULL, batch TEXT NOT NULL REFERENCES div_archives(batch),
       PRIMARY KEY(input,target,batch)) WITHOUT ROWID""",
)


def _metrics(archives, cases, unique, roots, unique_roots, families):
    return {"archives": archives, "cases": cases, "unique_normalized_cases": unique,
            "independent_roots": roots, "unique_normalized_roots": unique_roots,
            "unique_case_fraction": round(unique / cases, 8) if cases else None,
            "unique_root_fraction": round(unique_roots / roots, 8) if roots else None,
            "linked_variants": cases - roots, "declared_root_families": len(families),
            "effective_declared_root_families": (
                round(roots ** 2 / sum(v ** 2 for v in families.values()), 6) if roots else None)}


def _base(db):
    archives = db.execute("SELECT count(*) FROM div_archives").fetchone()[0]
    n, u = db.execute("SELECT count(*),count(DISTINCT norm) FROM div_cases").fetchone()
    r, ur = db.execute("SELECT count(*),count(DISTINCT norm) FROM div_cases WHERE is_root=1").fetchone()
    families = Counter(dict(db.execute("SELECT family,count(*) FROM div_cases WHERE is_root=1 GROUP BY family")))
    return (archives, n, u, r, ur), families


def _role_conflicts(db, pairs):
    by_input = defaultdict(set)
    for inp, target in pairs:
        by_input[inp].add(target)
    conflicts = []
    for inp, incoming in by_input.items():
        existing = dict(db.execute("SELECT target,min(batch) FROM div_roles WHERE input=? GROUP BY target", (inp,)))
        if len(incoming | set(existing)) > 1:
            conflicts.append({"input_sha256": inp, "candidate_targets": sorted(incoming),
                              "stored_targets": existing})
    return conflicts


def _compare(db, rows, batch):
    prior_norm, prior_root_norm = set(), set()
    exact_cases, near_cases = [], []
    incoming_seen = defaultdict(list)
    local = {}
    local_keys = defaultdict(set)
    for row in rows:
        same = list(db.execute(
            """SELECT cid,batch,raw,norm,is_root FROM div_cases WHERE raw=? OR norm=?
               ORDER BY cid LIMIT ?""", (row.raw, row.normalized, WITNESSES_PER_CASE)))
        indexed = db.execute("SELECT max(is_root) FROM div_cases WHERE norm=?", (row.normalized,)).fetchone()[0]
        if indexed is not None:
            prior_norm.add(row.normalized)
            if indexed:
                prior_root_norm.add(row.normalized)
        for cid in sorted(set(incoming_seen[row.raw] + incoming_seen[row.normalized])):
            other = local[cid]
            same.append((cid, batch, other.raw, other.normalized, other.primary))
        if same:
            exact_cases.append({
                "case_id": row.cid, "matches": [
                    {"case_id": cid, "batch_id": owner,
                     "reason": "identical visible history and exhibits" if raw == row.raw else
                               "normalized visible history and identical exhibits"}
                    for cid, owner, raw, _, _ in same[:WITNESSES_PER_CASE]]})
        elif row.keys:
            hits = []
            placeholders = ",".join("?" for _ in row.keys)
            candidates = db.execute(
                f"""SELECT c.cid,c.batch,c.view FROM div_cases c WHERE c.cid IN
                    (SELECT k.cid FROM div_keys k WHERE k.key IN ({placeholders})) ORDER BY c.cid""", row.keys)
            for cid, owner, view in candidates:
                score = _near(row.view, json.loads(view))
                if score:
                    hits.append((cid, owner, score))
            local_hits = set().union(*(local_keys[key] for key in row.keys))
            for cid in sorted(local_hits):
                other = local[cid]
                if other.root != row.root:
                    score = _near(row.view, other.view)
                    if score:
                        hits.append((other.cid, batch, score))
            if hits:
                hits.sort(key=lambda x: (-x[2]["user_bigram_jaccard"], -x[2]["source_bigram_jaccard"], x[0]))
                near_cases.append({"case_id": row.cid, "candidate_matches": len(hits),
                                   "matches": [dict(case_id=cid, batch_id=owner, **score)
                                               for cid, owner, score in hits[:WITNESSES_PER_CASE]]})
        incoming_seen[row.raw].append(row.cid)
        incoming_seen[row.normalized].append(row.cid)
        local[row.cid] = row
        for key in row.keys:
            local_keys[key].add(row.cid)
    return exact_cases, near_cases, prior_norm, prior_root_norm


def _run(db, rows, pairs, batch, digest, mode):
    base, families = _base(db)
    before = _metrics(*base, families)
    identity = _digest([sorted((r.cid, r.root, r.family, r.raw, r.normalized, _digest(r.view)) for r in rows),
                        sorted(pairs)])
    report = {"policy": POLICY, "batch_id": batch, "archive_sha256": digest, "decision": "CONFLICT",
              "committed": False, "idempotent": False, "registered_as": None,
              "exact_duplicates": [], "near_duplicates": [], "role_conflicts": [], "reasons": [],
              "metrics": {"before": before, "projected": before}, "mode": mode}
    claimed = list(db.execute("SELECT batch,sha,projection,mode,decision FROM div_archives WHERE batch=? OR sha=?",
                              (batch, digest)))
    if claimed:
        if len(claimed) == 1 and claimed[0][:3] == (batch, digest, identity):
            report.update(idempotent=True, registered_as=claimed[0][3], decision=claimed[0][4])
            report["reasons"].append("Already indexed with the same batch ID, archive digest and projections.")
        else:
            report["reasons"].append("Batch ID, archive digest or indexed projections conflict with a prior identity.")
        return report
    for row in rows:
        previous = db.execute("SELECT batch FROM div_cases WHERE cid=?", (row.cid,)).fetchone()
        if previous:
            report["reasons"].append(f"Case ID {row.cid} already belongs to {previous[0]}.")
            return report
    exact, near, existing, existing_roots = _compare(db, rows, batch)
    conflicts = _role_conflicts(db, pairs)
    roots = [r for r in rows if r.primary]
    new = len({r.normalized for r in rows} - existing)
    new_roots = len({r.normalized for r in roots} - existing_roots)
    families.update(r.family for r in roots)
    a, n, u, r, ur = base
    projected = _metrics(a + 1, n + len(rows), u + new, r + len(roots), ur + new_roots, families)
    report.update(exact_duplicates=exact, near_duplicates=near, role_conflicts=conflicts)
    report["metrics"]["projected"] = projected
    if exact:
        decision = "REJECT"
        report["reasons"].append("A complete visible situation duplicates a stored or another incoming case.")
    elif conflicts or near:
        decision = "REVIEW"
    else:
        decision = "PASS"
    if conflicts:
        report["reasons"].append("Identical role input has conflicting target digests.")
    if near:
        report["reasons"].append("Heuristic overlap requires review of the named cases and sources.")
    report["decision"] = decision
    if mode == "baseline" or (mode == "admit" and decision == "PASS"):
        db.execute("INSERT INTO div_archives VALUES (?,?,?,?,?)", (batch, digest, identity, mode, decision))
        db.executemany("INSERT INTO div_cases VALUES (?,?,?,?,?,?,?,?)", (
            (v.cid, batch, v.root, int(v.primary), v.family, v.raw, v.normalized, _dump(v.view)) for v in rows))
        db.executemany("INSERT INTO div_keys VALUES (?,?)", ((key, v.cid) for v in rows for key in v.keys))
        db.executemany("INSERT INTO div_roles VALUES (?,?,?)", ((inp, tgt, batch) for inp, tgt in pairs))
        report.update(committed=True, registered_as=mode)
    return report


def assess_archive(db_path, *, archive_sha256, batch_id, cases, members, mode="check", role_pairs=()):
    """Assess one pre-screened archive. Reject malformed input with ValueError/KeyError.
    
    'check' never writes. 'admit' rechecks under BEGIN IMMEDIATE and registers only PASS.
    'baseline' records verified historical content and its observed decision, including
    duplicate cases/conflicting role pairs. Baseline cannot overwrite any prior identity.
    An idempotent replay returns the prior decision and registration mode without a write.
    Database errors propagate; the caller must fail closed.
    """
    if mode not in {"check", "admit", "baseline"}:
        raise ValueError("unknown diversity mode")
    if not isinstance(batch_id, str) or not batch_id.strip() or not HEX.fullmatch(archive_sha256):
        raise ValueError("expected batch ID and lowercase SHA-256")
    pairs = set()
    for pair in role_pairs:
        if (not isinstance(pair, (tuple, list)) or len(pair) != 2 or
                any(not isinstance(v, str) or not HEX.fullmatch(v) for v in pair)):
            raise ValueError("role_pairs must contain pairs of lowercase SHA-256 digests")
        pairs.add(tuple(pair))
    cases = list(cases)
    by_id = {c["id"]: c for c in cases}
    if not cases or len(cases) != len(by_id):
        raise ValueError("missing cases or duplicate incoming case IDs")
    for case in cases:
        parent, relation = case["parent_case_id"], case["variant_relation"]
        if not ((parent is None and relation == "primary") or
                (parent in by_id and by_id[parent]["parent_case_id"] is None and relation in LINKS)):
            raise ValueError(f"invalid variant relation in {case['id']}")
    rows = [_case(case, members) for case in cases]
    db_path = Path(db_path)
    writable = mode != "check"
    scratch = not writable and not db_path.exists()
    destination = str(db_path) if writable else (":memory:" if scratch else db_path.resolve().as_uri() + "?mode=ro")
    db = sqlite3.connect(destination, timeout=60, isolation_level=None, uri=not writable and not scratch)
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE" if writable else "BEGIN")
        if writable or scratch:
            for statement in _DDL:
                db.execute(statement)
            ensure_schema(db)
            db.execute("INSERT INTO div_meta SELECT ? WHERE NOT EXISTS (SELECT 1 FROM div_meta)", (POLICY,))
        if list(db.execute("SELECT policy FROM div_meta")) != [(POLICY,)]:
            raise ValueError("incompatible diversity policy; rebuild index from verified archives")
        report = _run(db, rows, pairs, batch_id, archive_sha256, mode)
        if report["committed"]:
            record_cases(db, batch_id, cases)
        db.commit()
        return report
    finally:
        db.close()
