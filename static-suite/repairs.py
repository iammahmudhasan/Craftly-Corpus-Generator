"""Conservative pre-import edits and review hints for the V21 team archive.

Derived from the two Opus delivery lanes' REPAIR-POLICY.md, build_derivative.py,
scan_extract.py, synth_patterns.py and r3_review.py. All upload bytes are data.
Only byte-proven packaging and projection repairs run here. The caller runs the
full structural checker and owns non-public overlap, rights and execution custody.
"""

import ast
import hashlib
import json
import math
import re
from collections import Counter

MANIFEST = "MANIFEST.json"
CASES = "CASES.jsonl"
ROWS = "ROLE-CANDIDATES.jsonl"
COVERAGE = "coverage.json"
ROOTS = {MANIFEST, CASES, ROWS, COVERAGE}
OPS = {"DEMAND", "EXTRACT", "TRACE", "SYNTH", "CHAT"}
FORMAT = "craftly.alphabet.presentation.reference.v1"
V21_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}")
DIGEST = re.compile(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])", re.I)
NUM = re.compile(r"[+-]?\d+(?:(?:,\d{2,3})+)?(?:\.\d+)?")
BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
CUES = {
    "requested": r"propos|request|suggest|recommend|should|could|ask|প্রস্তাব|অনুরোধ|সুপারিশ",
    "void": r"void|cancel|withdraw|revok|rescind|supersed|no longer|annul|replac|বাতিল|প্রত্যাহার|রহিত|অকার্যকর|স্থগিত|বাদ|প্রতিস্থাপ",
    "pending": r"pending|await|subject to|in progress|under review|not yet|to be confirmed|draft|unsigned|unverified|অপেক্ষ|বিবেচনাধীন|প্রক্রিয়াধীন|খসড়া|অনুমোদন সাপেক্ষ|যাচাই",
}
WS = re.compile(r"[ \n\t\r]*")


def sha(b):
    return hashlib.sha256(b).hexdigest()


def encoded(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False,
                      allow_nan=False, separators=(",", ":")).encode()


def unique(pairs):
    fields = {}
    for k, v in pairs:
        if k in fields:
            raise ValueError("duplicate JSON key")
        fields[k] = v
    return fields


def number(s):
    value = float(s)
    if not math.isfinite(value):
        raise ValueError("nonfinite JSON number")
    return value


DECODER = json.JSONDecoder(object_pairs_hook=unique, parse_float=number, parse_constant=number)


def parse(text):
    obj = DECODER.decode(text)
    # json.loads allows isolated surrogates introduced via an escape.
    encoded(obj).encode()
    return obj


def parts(obj_text, key):
    """Locate a value in already validated JSON without reserializing siblings."""
    i = WS.match(obj_text).end() + 1
    while i < len(obj_text):
        i = WS.match(obj_text, i).end()
        field, i = DECODER.raw_decode(obj_text, i)
        start = WS.match(obj_text, WS.match(obj_text, i).end() + 1).end()
        _, end = DECODER.raw_decode(obj_text, start)
        if field == key:
            return start, end
        i = WS.match(obj_text, end).end() + 1
    raise ValueError("missing expected JSON field")


def replace(obj_text, key, raw_new):
    start, end = parts(obj_text, key)
    return obj_text[:start] + raw_new + obj_text[end:]


def control_text(data, path):
    """Only JSON syntax whitespace in root control files can be normalized."""
    text = data.decode("utf-8-sig")
    text = text.replace("\r\n", "\n")
    if "\r" in text or "\0" in text:
        raise ValueError(f"{path}: bare CR or NUL requires source review")
    if path.endswith(".jsonl"):
        lines = [line for line in text.split("\n") if line.strip(" \t")]
        text = "\n".join(lines) + ("\n" if lines and text.endswith("\n") else "")
    return text


def records(text, path):
    out = []
    for i, line in enumerate(text.split("\n"), 1):
        if line:
            try:
                o = parse(line)
                if not isinstance(o, dict):
                    raise ValueError("expected an object")
            except (TypeError, ValueError) as e:
                raise ValueError(f"{path} line {i}: {e}") from e
            out.append(o)
    return out


def index(items, key):
    result = {}
    for obj in items:
        k = obj[key]
        if not isinstance(k, str) or not k or k in result:
            raise ValueError(f"duplicate or missing {key}")
        result[k] = obj
    return result


def check_pins(manifest, members, control):
    if not isinstance(manifest.get("files"), list):
        raise ValueError("MANIFEST.json needs its original file inventory")
    entries = index(manifest["files"], "path")
    if set(entries) != set(members) - {MANIFEST}:
        raise ValueError("original manifest membership disagrees with the upload")
    for path, entry in entries.items():
        if set(entry) != {"path", "bytes", "sha256"} or type(entry["bytes"]) is not int:
            raise ValueError(f"{path}: invalid original manifest entry")
        sources = [members[path]]
        if path in control:
            # An editor can change only root record separators during transport.
            # Accept recovery only if those exact bytes satisfy the existing pin.
            sources.append(control[path].encode())
        if not any(entry["bytes"] == len(b) and entry["sha256"] == sha(b) for b in sources):
            raise ValueError(f"{path}: original manifest pin disagrees with uploaded bytes")
    return entries


def descendants(obj):
    stack = [obj]
    while stack:
        x = stack.pop()
        yield x
        if isinstance(x, dict):
            stack.extend(x.values())
        elif isinstance(x, list):
            stack.extend(x)


def stated_pins(obj):
    out = set()
    for value in descendants(obj):
        if isinstance(value, str) and len(value) >= 64:
            out.update(v.lower() for v in DIGEST.findall(value))
    return out


def event(level, code, message, row=None, **info):
    e = {"level": level, "code": code, "message": message, **info}
    if row is not None:
        e.update(row_id=row["id"], case_id=row["case_id"], operation=row["operation"])
    return e


def numerals(text):
    # A signed value must keep its sign. Ignore the representation of trailing
    # fractional zeroes; do not round, apply a tolerance, or equate percentages.
    values = set()
    for n in NUM.findall(text.translate(BN)):
        n = n.replace(",", "").lstrip("+")
        if "." in n:
            n = n.rstrip("0").rstrip(".")
        values.add(n)
    return values


def review_row(r, atoms, outputs_by_row, events_recorded):
    """Screens for potential human-review issues. A vocabulary match is never proof."""
    op, x, target = r["operation"], r["input"], r["target"]
    if not isinstance(x, dict) or not isinstance(target, str):
        return []
    signals = []

    def flag(code, detail):
        signals.append(event("advisory", code, detail, r))

    if op == "CHAT":
        mode = x.get("mode")
        visible = [x.get("messages", []), x.get("verified_state", {})]
        if mode == "progress":
            visible = [x.get("event", {}), x.get("previous", "")]
            e = x.get("event", {})
            if set(e) == {"type", "revision", "data"} and sha(canonical(e)) not in events_recorded:
                flag("progress_event_witness", "The case checks do not contain the matching event type, revision, and data. Verify the original event receipt.")
        output = target
        if mode == "present":
            # Structural IDs, schema versions and chart array indices are not assertions.
            try:
                deck = parse(target)
                output = " ".join(str(v) for block in deck[1:] for v in descendants(block["content"])
                                  if type(v) in (str, int, float))
            except (KeyError, TypeError, ValueError):
                return []
        source = encoded(visible)
        supported = numerals(source)
        if mode == "progress":
            supported.update(str(len(it)) for it in descendants(x.get("event")) if isinstance(it, list))
            ids = re.findall(r"\b[A-Za-z][A-Za-z0-9_.#-]*\d[A-Za-z0-9_.#-]*", target)
            if any(i.rstrip("-.").casefold() not in source.casefold() for i in ids):
                flag("progress_identifier", "Check each narrated identifier against the event or previous narration.")
        if numerals(output) - supported:
            flag("untraced_numeral", "A target numeral lacks a literal match in the visible input. Check arithmetic, units, and source grounding.")
    elif op == "EXTRACT":
        cues = x.get("text", "") + " " + encoded(x.get("header", {}))
        for status in sorted(set(re.findall(r"^Q\d+ (void|pending|requested)$", target, re.M))):
            if not re.search(CUES[status], cues, re.I):
                flag("extract_status_cue", f"Review {status} against the visible atom and header. The bilingual cue scan found no match.")
    elif op == "TRACE":
        for claim in x.get("claims", []):
            operand_text = " ".join(atoms.get(a, {}).get("text", "") for a in claim.get("operand_atoms", []))
            shown = str(claim.get("display", ""))
            value = str(claim.get("value", ""))
            numbers = numerals(shown) or numerals(value)
            if (numbers and not numbers & numerals(operand_text)) or (
                not numbers and not any(v and v in operand_text for v in (shown, value))
            ):
                flag("trace_prior_grounding", "Verify the prior claim from its operand atoms and the independently captured earlier revision.")
                break
    elif op == "SYNTH":
        # ASTs are data. No imports, compilation to bytecode, or execution of uploaded code.
        if len(target.encode()) > 4096:
            return signals
        lines = target.split("\n")
        case_numbers = numerals(str(x.get("request", "")))
        for fact in x.get("facts", []):
            case_numbers |= numerals(str(fact.get("pointer", "")))
        for line in lines:
            if line.startswith("BIND "):
                fields = line.split(" ", 3)
                if len(fields) == 4 and fields[2] == "setting" and fields[3] in case_numbers:
                    flag("synth_evidence_as_setting", "A numeric setting matches the request or a fact pointer. Verify evidence versus declared method constants.")
                    break
        outputs = outputs_by_row.get(r["id"], [])
        if outputs and "CODE" in lines and lines[-1] == "END_CODE":
            code = "\n".join(s[2:] if s.startswith("| ") else s[1:] for s in lines[lines.index("CODE") + 1:-1])
            try:
                tree = ast.parse(code)
            except (SyntaxError, ValueError, RecursionError):
                return signals
            constants = {str(n.value) for a in ast.walk(tree) if isinstance(a, ast.Assert)
                         for n in ast.walk(a.test) if isinstance(n, ast.Constant)}
            if (numerals(encoded(outputs)) - {"0", "1", "2", "-1", "100"}) & constants:
                flag("synth_gold_assertion", "An assertion literal matches a nontrivial number in the recorded output. Check for an independent derivation.")
    return signals


def demand_snapshot(r, case, checks, ledger, ledger_bytes):
    snap = checks.get("demand_snapshots", {}).get(r["id"])
    if snap is None or not r.get("evidence_ids"):
        return False
    messages = case["messages"]
    users = [m["content"] for m in messages if m["role"] == "user"]
    if len(users) < 2 or r["input"] != {"operation": "DEMAND", "request": users[-1]}:
        raise ValueError("DEMAND snapshot request disagrees with final user turn")
    expected_keys = {"user_turn", "history_sha256", "ledger_sha256", "inherited_user_turns", "visible_obligation_ids"}
    if (set(snap) != expected_keys or type(snap["user_turn"]) is not int or snap["user_turn"] != len(users)
            or snap["history_sha256"] != sha(canonical(messages[:2 * len(users) - 1]))
            or snap["ledger_sha256"] != sha(ledger_bytes)):
        raise ValueError("DEMAND snapshot history, ledger, or turn pin is invalid")
    obs = index(ledger["obligations"], "obl_id")
    visible = []
    for k, o in obs.items():
        clause = o["clause"]
        if not isinstance(clause, str) or not clause:
            raise ValueError("empty DEMAND obligation clause")
        if clause in users[-1]:
            visible.append(k)
        else:
            turn = snap["inherited_user_turns"].get(k)
            if type(turn) is not int or not 1 <= turn < len(users) or clause not in users[turn - 1]:
                raise ValueError("DEMAND snapshot inherited obligation has no earlier anchor")
    if (not visible or visible != snap["visible_obligation_ids"]
            or set(snap["inherited_user_turns"]) != set(obs) - set(visible)):
        raise ValueError("DEMAND snapshot does not partition the ledger obligations")
    return True


def extract_owner(r, exhibits, atoms, members):
    x = r["input"]
    atom = atoms.get(x.get("atom_id"))
    if not atom or atom.get("text") != x.get("text") or not isinstance(x.get("header"), dict):
        return None
    if any(k not in atom or atom[k] != v for k, v in x["header"].items()):
        return None
    eid = atom["exhibit_id"]
    if eid not in exhibits:
        return None
    e = exhibits[eid]
    raw = members[e["path"]]
    start, end = atom["byte_start"], atom["byte_end"]
    if (type(start) is int and type(end) is int and 0 <= start < end <= len(raw)
            and sha(raw) == e["sha256"] and sha(raw[start:end]) == atom["text_sha256"]
            and raw[start:end] == x["text"].encode()):
        return eid
    return None


def present_frame(row, raw_line):
    inp, value = row["input"], row["target"]
    if inp.get("mode") != "present" or inp.get("format") != FORMAT:
        return None
    if isinstance(value, list):
        start, end = parts(raw_line, "target")
        frame = raw_line[start:end]
    elif isinstance(value, str) and not value.lstrip().startswith("["):
        lines = value.removesuffix("\n").split("\n")
        if len(lines) < 2 or not all(line.strip() for line in lines):
            return None
        objects = [parse(line) for line in lines]
        if not all(isinstance(o, dict) for o in objects):
            return None
        # Preserve the exact lexical spelling of all numbers and strings.
        frame = "[" + ",".join(lines) + "]"
    else:
        return None
    objects = parse(frame)
    if (len(objects) < 2 or not all(isinstance(o, dict) for o in objects)
            or objects[0].get("schema") != FORMAT or objects[0].get("language") != row["language"]
            or objects[0].get("audience") != inp.get("audience")):
        raise ValueError("presentation framing lacks a matching header and typed blocks")
    return frame


def _repair(members):
    if not ROOTS <= set(members):
        raise ValueError("V21 archive is missing a required root control file")
    text = {p: control_text(members[p], p) for p in ROOTS}
    man = parse(text[MANIFEST])
    if (man.get("schema"), man.get("contract"), man.get("prompt_version"), man.get("partition")) != (
        "craftly.external-corpus.intake.v2", "r10-v1", "r11.2-v21", "train"
    ):
        raise ValueError("requires the V21 TRAIN manifest; partition and contract cannot be repaired")
    entries = check_pins(man, members, text)
    cases = index(records(text[CASES], CASES), "id")
    rows = records(text[ROWS], ROWS)
    role_index = index(rows, "id")
    if not all(V21_ID.fullmatch(i) for i in (*cases, *role_index)):
        raise ValueError("invalid V21 case or row ID")
    if any(o.get("partition") != "train" for o in [*cases.values(), *rows]):
        raise ValueError("contains a case or role outside TRAIN")
    if any(r.get("operation") not in OPS or r.get("case_id") not in cases for r in rows):
        raise ValueError("unknown role or unbound case")
    # Cache the actual indexed sidecars once, using only same-case paths.
    sides = {}
    signed_sidecar = False
    pins = stated_pins({k: v for k, v in man.items() if k != "files"})
    for path, raw in members.items():
        if path == MANIFEST:
            continue
        if path in (CASES, ROWS):
            for obj in (cases.values() if path == CASES else rows):
                pins.update(stated_pins(obj))
        elif path in (COVERAGE,) or path.endswith(("/checks.json", "/augmentation.json", "/ledger.json")):
            sides[path] = parse(text[path] if path in ROOTS else raw.decode("utf-8"))
            pins.update(stated_pins(sides[path]))
            if path == COVERAGE or path.endswith(("/checks.json", "/augmentation.json")):
                # Exhibit authority flags (for example signed=true) are ordinary
                # evidence and must not be mistaken for a digital signature.
                for value in descendants(sides[path]):
                    if isinstance(value, dict) and {"signature", "jws", "digital_signature", "signatures"}.intersection(value):
                        signed_sidecar = True
        elif path.endswith(".json"):
            pins.update(stated_pins(parse(raw.decode("utf-8"))))
        elif path.endswith(".jsonl"):
            for value in raw.decode("utf-8").split("\n"):
                if value:
                    pins.update(stated_pins(parse(value)))
        else:
            # A plain-text exhibit may itself contain a custody digest.
            pins.update(v.lower() for v in DIGEST.findall(raw.decode("utf-8")))
    events = []
    for p in sorted(ROOTS):
        if text[p].encode() != members[p]:
            events.append(event("repair", "control_whitespace",
                                "Normalized BOM, CRLF or blank JSONL separators in a root control file.", path=p))
    raw_lines = text[ROWS].split("\n")
    contexts = {}
    for i, r in enumerate(rows):
        c = cases[r["case_id"]]
        cid = c["id"]
        if cid not in contexts:
            chk, led_path = c["checks_path"], c["ledger_path"]
            if chk != f"cases/{cid}/checks.json" or (led_path and led_path != f"cases/{cid}/ledger.json"):
                raise ValueError("case sidecars must be owned by their case")
            led = sides[led_path] if led_path else {}
            exhibits = index(c["exhibits"], "id")
            if any(not e["path"].startswith(f"cases/{cid}/") for e in exhibits.values()):
                raise ValueError("foreign exhibit path")
            checks = sides[chk]
            outputs = {}
            for e in checks.get("executions", []):
                if isinstance(e, dict) and isinstance(e.get("row_id"), str) and "output" in e:
                    outputs.setdefault(e["row_id"], []).append(e["output"])
            captured = set()
            for e in descendants(checks):
                if isinstance(e, dict) and {"type", "revision", "data"} <= e.keys():
                    captured.add(sha(canonical({k: e[k] for k in ("type", "revision", "data")})))
            contexts[cid] = checks, led, index(led.get("atoms", []), "atom_id"), exhibits, outputs, captured
        chk, led, atoms, exhibits, outputs, captured = contexts[cid]
        line = raw_lines[i]
        old_line = line
        op, ids = r["operation"], r["evidence_ids"]
        if not isinstance(ids, list) or not all(isinstance(v, str) for v in ids):
            raise ValueError(f"{r['id']}: evidence_ids must be an array of strings")
        edited = []
        if op == "DEMAND" and demand_snapshot(r, c, chk, led, members.get(c["ledger_path"])):
            line = replace(line, "evidence_ids", "[]")
            edited.append(("demand_snapshot_evidence", "Cleared row-only evidence IDs after verifying the exact request history, ledger and obligation scope."))
        else:
            kept = list(dict.fromkeys(ids))
            if op == "EXTRACT" and set(ids) - exhibits.keys():
                owner = extract_owner(r, exhibits, atoms, members)
                if owner in ids:
                    kept = [eid for eid in kept if eid in exhibits]
            if kept != ids:
                line = replace(line, "evidence_ids", encoded(kept))
                edited.append(("evidence_membership", "Removed repeated evidence IDs or out-of-case EXTRACT IDs after checking the owning source bytes."))
        if op == "CHAT":
            frame = present_frame(r, old_line)
            if frame is not None:
                start, end = parts(old_line, "target")
                old_form = r["target"].encode() if isinstance(r["target"], str) else canonical(r["target"])
                if {sha(old_form), sha(old_line[start:end].encode())} & pins:
                    raise ValueError(f"{r['id']}: a bundled receipt pins the original presentation target; obtain a new receipt")
                line = replace(line, "target", encoded(frame))
                edited.append(("present_array_wire", "Reframed the existing presentation objects as one array in a target string; all block values and order were preserved."))
        if edited:
            if sha(old_line.encode()) in pins or sha(canonical(r)) in pins:
                raise ValueError(f"{r['id']}: a bundled receipt pins this row; obtain a new receipt")
            for code, description in edited:
                events.append(event("repair", code, description, r, path=ROWS, line=i + 1,
                                    before_sha256=sha(old_line.encode()), after_sha256=sha(line.encode())))
            r = parse(line)
            raw_lines[i] = line
        events.extend(review_row(r, atoms, outputs, captured))
    text[ROWS] = "\n".join(raw_lines)
    # Counts are derived inventory. Leave coverage claims, rights and readiness
    # fields untouched. Addition of a missing schema field needs author review.
    actual = Counter(c["language"] for c in cases.values())
    actual.update(r["operation"].lower() for r in rows)
    expected = {k: actual[k] for k in ["bn", "en", *sorted(o.lower() for o in OPS)]}
    expected["cases"] = len(cases)
    counts = man["counts"]
    if set(counts) >= set(expected) and any(type(counts[k]) is not int or counts[k] != v for k, v in expected.items()):
        start, end = parts(text[MANIFEST], "counts")
        count_text = text[MANIFEST][start:end]
        for k, v in expected.items():
            if type(counts[k]) is not int or counts[k] != v:
                count_text = replace(count_text, k, str(v))
        text[MANIFEST] = replace(text[MANIFEST], "counts", count_text)
        events.append(event("repair", "manifest_counts", "Recomputed manifest case, language and role counts from the pinned TRAIN records.", path=MANIFEST))
    out = dict(members)
    repin = False
    for path in (CASES, ROWS, COVERAGE):
        updated = text[path].encode()
        if updated == members[path]:
            continue
        if sha(members[path]) in pins:
            raise ValueError(f"{path}: an additional receipt pins its bytes; obtain a new receipt")
        updated_hash = sha(updated)
        if entries[path]["sha256"] != updated_hash:
            if entries[path]["sha256"] in pins:
                raise ValueError(f"{path}: an additional receipt pins the original declared member; obtain a new receipt")
            entries[path].update(bytes=len(updated), sha256=updated_hash)
            repin = True
        out[path] = updated
    if repin:
        text[MANIFEST] = replace(text[MANIFEST], "files", encoded(list(entries.values())))
        events.append(event("repair", "manifest_reseal", "Updated only the file inventory after verifying every original member pin.", path=MANIFEST))
    out[MANIFEST] = text[MANIFEST].encode()
    if out[MANIFEST] != members[MANIFEST]:
        attested = {"signature", "signatures", "signed", "attestation", "attestations", "jws", "signature_sha256"}
        if signed_sidecar:
            raise ValueError("a bundled checks or coverage signature requires issuer review before resealing")
        if any(str(k).casefold() in attested for obj in descendants(man) if isinstance(obj, dict) for k in obj) or sha(members[MANIFEST]) in pins:
            raise ValueError("a signed or additionally pinned manifest requires issuer review before resealing")
    return out, events, []


def repair(members: dict[str, bytes]) -> tuple[dict[str, bytes], list[dict], list[str]]:
    """Transactional on hard failures; advisories preserve candidacy and original claims."""
    try:
        return _repair(members)
    except (ValueError, TypeError, KeyError, AttributeError, IndexError, RecursionError, OverflowError) as exc:
        return dict(members), [], [f"V21 repair held: {str(exc)[:350]}"]
