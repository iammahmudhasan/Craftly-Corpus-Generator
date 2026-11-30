"""Static reference wire checks adapted from the trusted V21 generator prompt, section 9.4.

Prompt SHA-256: 93e2894c4c2369563c4894714c3df6ade21087cd6c421dd37363d13b52c953f0.
The transport supplies member bytes after CRC and ZIP metadata checks.
"""

def check_members(raw):
    """Structural check only. Never extract members, import archive code or execute SYNTH."""
    import ast, hashlib, json, math, re, unicodedata
    from collections import Counter, defaultdict
    from datetime import datetime
    from decimal import Decimal
    from pathlib import PurePosixPath

    location = ""
    remaining_work = 96 * 1024 * 1024
    def require(ok, reason):
        if not ok:
            raise ValueError((location + ": " if location else "") + reason)
    def spend(cost):
        nonlocal remaining_work
        remaining_work -= cost
        require(remaining_work >= 0, "validator work budget exceeded; review offline")
    def text(s): return isinstance(s, str) and bool(s.strip())
    def sha(b): return hashlib.sha256(b).hexdigest()
    def unique(seq): return len(seq) == len(set(seq))
    def keys(obj, names): return isinstance(obj, dict) and set(obj) == set(names.split())
    def ident(s): return isinstance(s, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", s)
    def pointer(line, s): return text(s) and len(s) <= 64 and line.find(s) >= 0 and line.find(s) == line.rfind(s)
    def obj(pairs):
        require(unique([k for k, _ in pairs]), "duplicate JSON key")
        return dict(pairs)
    def finite(s):
        v = float(s)
        require(math.isfinite(v), "nonfinite JSON number")
        return v
    def parse(s):
        # Bound unusually dense structures before allocating the JSON tree.
        if s.count(",") + s.count(":") > 300000:
            raise ValueError("JSON structure exceeds validator work budget")
        v = json.loads(s, object_pairs_hook=obj, parse_float=finite, parse_constant=finite)
        # Reject escaped lone surrogate codepoints as well as invalid literal UTF-8.
        json.dumps(v, ensure_ascii=False, allow_nan=False).encode("utf-8")
        return v
    def norm(x):
        if isinstance(x, str): return " ".join(unicodedata.normalize("NFKC", x).casefold().split())
        if isinstance(x, dict): return {k:norm(v) for k,v in x.items()}
        if isinstance(x, list): return [norm(v) for v in x]
        return x
    def digest(x):
        return sha(json.dumps(x, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode())

    roots = {"MANIFEST.json","CASES.jsonl","ROLE-CANDIDATES.jsonl","coverage.json"}
    roles = {"CHAT","DEMAND","EXTRACT","TRACE","SYNTH"}
    kinds = set("quantity judgement explanation artifact exact_content prohibition format".split())
    attributes = set("entity role amount rate quantity unit date deadline effective_date cutoff condition authority reference_id status_change measurement parameter exclusion".split())
    headers = set("issuer signed numbered dated memo subject row_label column_label".split())
    cap, member_cap = 32*1024*1024, 8*1024*1024
    require(isinstance(raw,dict) and 0 < len(raw) <= 4096, "V21 member count")
    require(roots <= raw.keys(), "missing V21 root files: " + ", ".join(sorted(roots - raw.keys())))
    parsed, spellings = {}, {}
    require(all(type(b) is bytes and len(b) <= member_cap for b in raw.values()) and
            sum(map(len,raw.values())) <= cap, "V21 expansion limit")
    for name,b in raw.items():
        location = name
        require(isinstance(name,str) and isinstance(b,bytes), "expected a name and raw bytes")
        require(len(name) <= 4096 and name.count("/") < 64, "member path exceeds safe validation budget")
        parts = name.split("/")
        p = PurePosixPath(name)
        require(not p.is_absolute() and str(p) == name and all(
            part not in ("", ".", "..") and ":" not in part and chr(92) not in part
            and not any(ord(ch) < 32 or ord(ch) == 127 for ch in part) for part in parts),
            "unsafe V21 member path")
        require(name in roots or (len(parts) >= 3 and parts[0] == "cases" and ident(parts[1])
                and p.suffix in {".txt",".csv",".json",".jsonl"}), "unexpected V21 member: " + name)
        for n in range(1, len(parts)+1):
            prefix = "/".join(parts[:n])
            alias = unicodedata.normalize("NFC",prefix).casefold()
            require(spellings.setdefault(alias,prefix) == prefix, "aliased member or directory")
        require(not any(str(parent) in raw for parent in p.parents),"file/directory collision")
        require(not b.startswith(bytes.fromhex("efbbbf")) and b"\r" not in b and b"\x00" not in b,
                "UTF-8/LF hygiene: " + name)
        source = b.decode("utf-8")
        if name.endswith(".json"):
            parsed[name] = parse(source)
        elif name.endswith(".jsonl"):
            require(source.count("\n") <= 65536, "JSONL record budget exceeded")
            lines = source.split("\n")
            if lines[-1] == "": lines.pop()
            parsed[name] = [parse(line) for line in lines]
            require(all(isinstance(v,dict) for v in parsed[name]),"expected JSONL object: " + name)
    location = "MANIFEST.json"
    m,cov = parsed["MANIFEST.json"],parsed["coverage.json"]
    require((m["schema"],m["contract"],m["prompt_version"],m["partition"]) ==
            ("craftly.external-corpus.intake.v2","r10-v1","r11.2-v21","train"), "wrong archive contract")
    require(m["track"] in ("office","discovery","learning") and text(m["batch_id"]) and text(m["rights"]["status"])
            and text(m["generator"]["model"]) and datetime.fromisoformat(m["generator"]["generated_at_utc"].replace("Z","+00:00")).utcoffset() is not None,
            "invalid generator, track, time, rights or batch")
    entries=m["files"]
    require(isinstance(entries,list) and len(entries)==len(raw)-1 and {f["path"] for f in entries} == set(raw)-{"MANIFEST.json"},
            "manifest duplicates, omissions or extras")
    for f in entries:
        b=raw[f["path"]]
        require(keys(f,"path bytes sha256") and type(f["bytes"]) is int and f["bytes"]==len(b) and f["sha256"]==sha(b), "bad manifest pin: "+f["path"])

    location = "CASES.jsonl / ROLE-CANDIDATES.jsonl"
    cases,rows=parsed["CASES.jsonl"],parsed["ROLE-CANDIDATES.jsonl"]
    by={c["id"]:c for c in cases}
    ids={r["id"]:r for r in rows}
    require(len(by)==len(cases) and len(ids)==len(rows) and all(ident(i) for i in [*by,*ids]), "invalid or duplicate case/row ID")
    counts={"cases":len(cases),**{k:sum(c["language"]==k for c in cases) for k in ("bn","en")},
            **{op.lower():sum(r["operation"]==op for r in rows) for op in roles}}
    require(all(type(m["counts"].get(k)) is int and m["counts"][k]==v for k,v in counts.items()), "case/language/role count mismatch")
    checks,ledgers,atoms,facts,docs = {},{},{},{},{}
    consumed=set(roots)
    def index(values,key):
        require(isinstance(values,list) and all(isinstance(v,dict) and text(v.get(key)) for v in values),"invalid "+key+" table")
        out={v[key]:v for v in values}
        require(len(values)==len(out),"duplicate "+key)
        return out
    def owned(cid,name):
        require(isinstance(name,str) and name.startswith("cases/"+cid+"/") and name in raw, "foreign/missing case-local member")
        return name
    def refs(xs, table): return isinstance(xs,list) and all(isinstance(v,str) and v in table for v in xs)

    def verify_ledger(ledger,case_docs,turns):
        require(ledger["schema"]=="craftly.r10.ledger.v1" and ledger["gate"] in ("RELEASE","PARTIAL","HOLD")
                and all(isinstance(ledger[k],list) for k in ("atoms","facts","claims","atom_dispositions","fact_dispositions","tensions","obligations","hypotheses")), "incomplete ledger")
        aa=index(ledger["atoms"],"atom_id"); ff=index(ledger["facts"],"fact_id")
        claims=index(ledger["claims"],"claim_id"); index(ledger["obligations"],"obl_id")
        spans=defaultdict(list)
        for a in aa.values():
            eid=a["exhibit_id"]; lo,hi=a["byte_start"],a["byte_end"]
            require(eid in case_docs and type(lo) is int and type(hi) is int and 0<=lo<hi<=len(raw[case_docs[eid]["path"]]), "bad atom bounds")
            frag=raw[case_docs[eid]["path"]][lo:hi]
            require(frag==a["text"].encode() and sha(frag)==a["text_sha256"] and headers<=a.keys() and
                    all(a[k] is None or (type(a[k]) is bool if k in ("signed","numbered") else isinstance(a[k],str)) for k in headers),
                    "atom text, hash or header mismatch")
            spans[eid].append((lo,hi))
        for eid,e in case_docs.items():
            pos=0
            for lo,hi in sorted(spans[eid]):
                require(lo==pos,"overlap/gap in exhibit atoms");pos=hi
            require(pos==len(raw[e["path"]]),"unaccounted exhibit bytes")
        for f in ff.values():
            require(f["atom_id"] in aa and f["origin"] in ("parser_verified","extract_v1","whole_read_v1"),"foreign fact atom or origin")
        for claim in claims.values(): require(refs(claim["operands"],ff),"unknown claim operand")
        hyps=index(ledger["hypotheses"],"hyp_id")
        for h in hyps.values():
            require(h.get("parent_hyp_id") is None or (h["parent_hyp_id"] in hyps and h["parent_hyp_id"]!=h["hyp_id"]),"invalid hypothesis parent")
        for t in ledger["tensions"]: require(refs(t["atoms"],aa) and refs(t["claims"],claims),"unknown tension operand")
        for field,key,table in [("atom_dispositions","atom_id",aa),("fact_dispositions","fact_id",ff)]:
            ds=index(ledger[field],key)
            require(ds.keys()==table.keys() and all(d["state"] in ("open","bound","ruled_out") for d in ds.values()), "missing/foreign ledger disposition")
        spend(sum(map(len,turns)) * len(ledger["obligations"]))
        for o in ledger["obligations"]:
            require(o["kind"] in kinds and text(o["slot"]) and text(o["clause"]) and any(o["clause"] in t for t in turns),"unanchored obligation")
        return aa,ff

    for cid,c in by.items():
        location = cid
        require(keys(c,"id partition track language domain difficulty family parent_case_id variant_relation workplace messages exhibits ledger_path checks_path status")
                and c["partition"]=="train" and c["track"]==m["track"] and c["language"] in ("en","bn")
                and c["difficulty"] in ("easy","moderate","hard","complex","impossible") and text(c["family"]) and text(c["domain"]), "case envelope: "+cid)
        msgs=c["messages"]
        require(isinstance(msgs,list) and msgs and all(keys(v,"role content") and v["role"]==("user","assistant")[i%2] and text(v["content"])
                    for i,v in enumerate(msgs)), "invalid conversation: "+cid)
        parent=c["parent_case_id"]
        require((parent is None and c["variant_relation"]=="primary") or
                (parent in by and parent!=cid and by[parent]["parent_case_id"] is None and c["variant_relation"] in
                 ("equivalent_request","decisive_change","placebo","missing_evidence","mechanism_transfer","translation")), "invalid case parent/relation")
        base="cases/"+cid+"/"
        cp=owned(cid,c["checks_path"])
        require(cp==base+"checks.json" and isinstance(parsed[cp],dict) and parsed[cp], "missing case checks")
        consumed.add(cp); checks[cid]=parsed[cp]
        docs[cid]=index(c["exhibits"],"id")
        for e in docs[cid].values():
            ep=owned(cid,e["path"])
            require(ep not in consumed and sha(raw[ep])==e["sha256"],"duplicate exhibit path or source hash mismatch")
            consumed.add(ep)
        lp=c["ledger_path"]
        if lp is None:
            require(not docs[cid],"case with exhibits needs a ledger")
            ledgers[cid]=None; atoms[cid]={}; facts[cid]={}
            continue
        require(owned(cid,lp)==base+"ledger.json" and lp not in consumed,"incorrect ledger path")
        consumed.add(lp)
        ledger=ledgers[cid]=parsed[lp]
        atoms[cid],facts[cid]=verify_ledger(ledger,docs[cid],[v["content"] for v in msgs if v["role"]=="user"])

    # Track defects which make an otherwise inspectable structural reference incomplete.
    missing=[]
    def complete(ok,reason):
        if not ok: missing.append(reason)
    core=[c for c in cases if c["parent_case_id"] is None]
    dossiers={c["id"]:(digest(norm([v for v in c["messages"] if v["role"]=="user"])),
                        tuple(sorted(e["sha256"] for e in c["exhibits"]))) for c in core}
    complete(len(set(dossiers.values()))>=3,"three distinct core dossiers")
    complete({c["language"] for c in core}=={"en","bn"},"original core work in both languages")
    complete(any(sum(v["role"]=="user" for v in c["messages"])>=4 for c in cases),"four-user-turn trajectory")
    required={"equivalent_request":2,"decisive_change":1,"placebo":1,"missing_evidence":1,"mechanism_transfer":1}
    good_family=False
    children_by_parent=defaultdict(list)
    for variant in cases:
        if variant["parent_case_id"] is not None:
            children_by_parent[variant["parent_case_id"]].append(variant)
    for c in core:
        location = c["id"]
        aug="cases/"+c["id"]+"/augmentation.json"
        children=children_by_parent[c["id"]]
        if aug not in parsed: continue
        consumed.add(aug)
        # The index may be a list or an object containing a variants list.
        obj_aug=parsed[aug]; entries=obj_aug.get("variants") if isinstance(obj_aug,dict) else obj_aug
        linked=index(entries,"case_id")
        require(set(linked)=={v["id"] for v in children},"augmentation lineage membership")
        for v in children:
            a=linked[v["id"]]
            require(a["parent_case_id"]==c["id"] and a["variant_relation"]==v["variant_relation"],"augmentation disagrees with case")
            if "role_projections" in a:
                require(refs(a["role_projections"],ids) and all(ids[i]["case_id"]==v["id"] for i in a["role_projections"]),"foreign augmentation projection")
            if "shared_projections" in a: require(refs(a["shared_projections"],ids),"unknown shared projection")
        hist=Counter(v["variant_relation"] for v in children)
        good_family |= all(hist[k]>=n for k,n in required.items())
    complete(good_family,"anchor plus six checked linked variants with required relations")

    def trace_value(s):
        s=s.strip().translate(str.maketrans("০১২৩৪৫৬৭৮৯","0123456789"))
        if re.fullmatch(r"[+-]?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})(?:\.[0-9]+)?",s):
            return Decimal(s.replace(",",""))
        return s
    def wire(s):
        out=[]
        for line in s.split("\n"):
            tag,sep,val=line.partition(" ")
            if line.startswith("|") and out:
                k,v=out[-1]; out[-1]=(k,v+"\n"+line[1:])
            else:
                require(sep and val and not val.startswith(" "),"invalid wire field")
                out.append((tag,val))
        return out
    def kernel(y,visible,turns,parsed_names):
        lines=y.split("\n"); names=set()
        while lines and lines[0].startswith("BIND "):
            _,name,kind,arg=lines.pop(0).split(" ",3)
            require(name.isidentifier() and name not in names and text(arg) and kind in "value replaced table parsed text request reading absent rule setting".split(),"invalid BIND")
            names.add(name)
            if kind in ("value","replaced","rule"): require(arg[:1]=="@" and arg[1:] in visible,"unbound/ruled-out fact")
            if kind=="request":
                phrase=parse(arg) if arg.startswith('"') else arg
                require(text(phrase), "empty BIND request")
                # corpus.request_binding_span(unique=False): bare numeric spans
                # cannot be substrings of another quantity, including decimals.
                if re.fullmatch(r"[+−-]?\d+(?:[.,]\d+)*", phrase):
                    anchored = re.compile(r"(?<![\d+−-])(?<!\d[.,])" + re.escape(phrase)
                                          + r"(?!\d|[.,]\d)")
                    require(any(anchored.search(t) for t in turns), "unanchored numeric BIND request")
                else:
                    require(any(phrase in t for t in turns),"BIND request crosses original user turns")
            if kind=="parsed": require(arg.split()[0] in parsed_names,"unknown parsed source")
        require(names and len(lines)>=5 and lines[0]=="LANG python3" and lines[1].startswith("IMPORTS ") and
                lines[2]=="CODE" and lines[-1]=="END_CODE" and all(s.startswith("|") for s in lines[3:-1]),"SYNTH frame")
        modules=set() if lines[1]=="IMPORTS -" else {s.strip() for s in lines[1][8:].split(",")}
        require(modules<=set("decimal fractions math itertools functools statistics collections datetime heapq bisect json".split()),"kernel module policy")
        tree=ast.parse("\n".join(s[2:] if s.startswith("| ") else s[1:] for s in lines[3:-1]))
        fs=[n for n in tree.body if isinstance(n,ast.FunctionDef)]
        require(len(fs)==1 and fs[0].name=="solve" and [a.arg for a in fs[0].args.args]==["inputs"],"missing solve(inputs)")
        require(all(isinstance(n,(ast.FunctionDef,ast.Import,ast.ImportFrom)) for n in tree.body) and not fs[0].decorator_list and
                not fs[0].args.vararg and not fs[0].args.kwarg and not fs[0].args.kwonlyargs and not fs[0].args.posonlyargs and not fs[0].args.defaults, "kernel must define only the named entrypoint and declared imports")
        for n in ast.walk(tree):
            require(not isinstance(n,(ast.Global,ast.Nonlocal)) and not(isinstance(n,ast.Name) and n.id in
                    "open eval exec compile __import__ globals locals vars getattr setattr delattr input breakpoint exit quit os sys subprocess socket".split())
                    and not(isinstance(n,ast.Attribute) and n.attr.startswith("__")),"kernel static policy")
            if isinstance(n,ast.Import): require(all(a.name in modules for a in n.names),"undeclared import")
            if isinstance(n,ast.ImportFrom): require(not n.level and n.module in modules,"undeclared import-from")

    seen_exact=set(); families={}; seen_variants=set()
    def record_identity(x,obligations,turns):
        # Keep canonical visible inputs globally unique, regardless of target or case metadata.
        exact=digest(x)
        require(exact not in seen_exact,"duplicate exact model input with identical or conflicting supervision")
        seen_exact.add(exact)
        family=digest(norm(x))
        op=x["operation"]
        requests=([m["content"] for m in x["messages"] if m["role"]=="user"] if op=="CHAT" and "messages" in x
                  else [x["request"]] if op=="DEMAND" else turns if op=="SYNTH" else [])
        literals={o["clause"] for o in obligations if o.get("kind")=="exact_content" and text(o.get("clause"))}
        shape=[]; signature=[]
        spend(sum(map(len,requests)) * len(literals))
        for n,request in enumerate(requests):
            ranges=[]
            for literal in literals:
                start=request.find(literal)
                while start!=-1:
                    require(len(ranges) < 65536, "literal scope match budget exceeded")
                    spend(16)
                    ranges.append((start,start+len(literal)))
                    start=request.find(literal,start+1)
            if not ranges: continue
            merged=[]
            for lo,hi in sorted(ranges):
                if merged and lo<=merged[-1][1]: merged[-1][1]=max(merged[-1][1],hi)
                else: merged.append([lo,hi])
            pieces=[]; values=[]; last=0
            for lo,hi in merged:
                pieces.append([norm(request[last:lo]),norm(request[lo:hi])])
                values.append(request[lo:hi]); last=hi
            shape.append([n,pieces,norm(request[last:])]); signature.append([n,values])
        pattern=digest(shape) if shape else ""
        require(families.setdefault(family,pattern)==pattern,"duplicate normalized model input with inconsistent literal scope")
        variant=digest([family,signature]) if signature else family
        require(variant not in seen_variants,"duplicate/conflicting normalized model input with identical literal content")
        seen_variants.add(variant)

    stateful=[]; by_role=defaultdict(set); read_atoms=defaultdict(set)
    declared_prefixes={}; demand_declarations={}
    for cid,chk in checks.items():
        location = cid
        for rid,d in chk.get("demand_snapshots",{}).items():
            require(rid in ids and ids[rid]["case_id"]==cid and ids[rid]["operation"]=="DEMAND","foreign DEMAND snapshot")
            demand_declarations[rid]=d
    for cid,chk in checks.items():
        location = cid
        for rid,handle in chk.get("synth_prefixes",{}).items():
            require(rid in ids and ids[rid]["case_id"]==cid and ids[rid]["operation"]=="SYNTH" and
                    keys(handle,"revision user_turn ledger_path ledger_sha256") and type(handle["revision"]) is int and handle["revision"]>0,
                    "invalid SYNTH prefix declaration")
            rp=owned(cid,handle["ledger_path"])
            require(rp=="cases/"+cid+"/prefixes/"+rid+".json" and rp not in consumed and sha(raw[rp])==handle["ledger_sha256"],"SYNTH prefix snapshot pin")
            consumed.add(rp); declared_prefixes[rid]=handle
    require(consumed==set(raw),"unreferenced or foreign ZIP member: "+str(sorted(set(raw)-consumed)[:4]))

    for rid,r in ids.items():
        location = rid
        op=r["operation"]; cid=r["case_id"]; x,y=r["input"],r["target"]
        require(keys(r,"id case_id partition operation profile language family input target evidence_ids") and cid in by and op in roles
                and isinstance(x,dict) and x.get("operation")==op and text(y) and "<|im_" not in y and "\r" not in y and "\0" not in y
                and (op=="CHAT" or len(y.encode())<=4096) and r["profile"] in {"r10."+op.lower()+".v1_"+n for n in ("2k","4k","8k")},"role envelope: "+rid)
        c=by[cid]; msgs=c["messages"]; spend(len(msgs)); turns=[v["content"] for v in msgs if v["role"]=="user"]
        evidence=r["evidence_ids"]
        require((r["language"],r["family"],r["partition"])==(c["language"],c["family"],"train") and refs(evidence,docs[cid]) and unique(evidence),"role case/evidence scope")
        by_role[cid].add(op); ledger=ledgers[cid]; aa=atoms[cid]; ff=facts[cid]
        scope=ledger; visible_turns=turns
        if rid in declared_prefixes:
            h=declared_prefixes[rid]; scope=parsed[h["ledger_path"]]; visible_turns=turns[:h["user_turn"]]
        obligations=scope["obligations"] if scope is not None else []
        if rid in demand_declarations:
            subset=demand_declarations[rid]["visible_obligation_ids"]
            obligations=[o for o in obligations if o["obl_id"] in subset]
        record_identity(x,obligations,visible_turns)
        if ledger is None:
            require(op=="CHAT" and x.get("mode") is None and x.get("verified_state")=={} and
                    x.get("tool_context")=={"allowed_tools":[],"required":False},"null ledger permits only self-contained CHAT")
        if op in ("EXTRACT","TRACE"):
            expected={"operation","atom_id","header","text"}|({"claims"} if op=="TRACE" else set())
            require(set(x)==expected and x["atom_id"] in aa,"reader input closure")
            a=aa[x["atom_id"]]; head=x["header"]
            require(set(head)==headers and all(head[k]==a[k] and (head[k] is None or
                    (type(head[k]) is bool if k in ("signed","numbered") else isinstance(head[k],str))) for k in headers)
                    and a["exhibit_id"] in evidence and x["text"]==a["text"],"source-neutral atom/header/owning exhibit")
            read_atoms[cid,op].add(x["atom_id"]);fields=wire(y)
            if op=="EXTRACT":
                spend(len(ff))
                group=[f for f in ff.values() if f["atom_id"]==x["atom_id"] and f["origin"]=="extract_v1"]
                require(not a.get("parser") and len(group)<=4,"EXTRACT requires neural atom and 0–4 facts")
                target=[]
                for n,f in enumerate(group,1):
                    g=str(n);require(f["attribute"] in attributes and f["status"] in ("in_force","pending","requested","void"),"EXTRACT fact code")
                    target.extend([("T"+g,"source|*|"+f["attribute"]),("P"+g,f["pointer"]),("Q"+g,f["status"])])
                    for tag,key in [("P","pointer"),("X","replaced_span"),("K","qualifier_span")]:
                        if f.get(key) is not None:
                            require(pointer(a["text"],f[key]),"nonunique, missing or >64-codepoint EXTRACT pointer")
                            if tag!="P":target.append((tag+g,f[key]))
                require(fields==(target or [("Z1","-")]),"EXTRACT fields or source disposition")
            else:
                claims=index(x["claims"],"claim_id")
                require(claims and all(keys(q,"claim_id slot value display operand_atoms kind") and
                        re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]*",q["claim_id"]) and
                        refs(q["operand_atoms"],aa) and x["atom_id"] not in q["operand_atoms"] for q in claims.values()),"TRACE prior table")
                require([k for k,v in fields]==list("DCVW"),"TRACE ordering")
                d,claim,val,why=[v for k,v in fields]
                require((claim=="-" or claim in claims) and (val=="-" or pointer(x["text"],val)) and why in
                        ("-","প্রতিস্থাপন","অননুমোদিত","ক্ষমতাহীন","পুনরাবৃত্ত","পরিধির-বাইরে","ভিন্ন-বিষয়"),"TRACE value, reason or claim")
                require((d=="বদলায়" and claim in claims and val!="-" and why in ("-","প্রতিস্থাপন") and
                         all(trace_value(val)!=trace_value(str(claims[claim][k])) for k in ("value","display"))) or
                        (d=="বাঁধা" and claim in claims and why=="-") or (d=="বাদ" and why!="-") or
                        (d=="অনিশ্চিত" and (claim,val,why)==("-","-","-")),"invalid TRACE transition")
                stateful.append(rid)
        elif op=="DEMAND":
            require(keys(x,"operation request") and x["request"]==turns[-1],"request-only DEMAND")
            fields=wire(y)
            require(len(fields)>=2 and fields[0][0]=="ROUTE" and fields[0][1] in ("ledger","whole_read","direct_chat","python_solve","discover")
                    and fields[1][0]=="TYPE" and re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]*",fields[1][1]),"DEMAND route/type")
            obligations=ledger["obligations"]
            if rid in demand_declarations:
                d=demand_declarations[rid]
                require(keys(d,"user_turn history_sha256 ledger_sha256 visible_obligation_ids inherited_user_turns") and
                        type(d["user_turn"]) is int and d["user_turn"]==len(turns) and d["history_sha256"]==digest(msgs[:2*len(turns)-1])
                        and d["ledger_sha256"]==sha(raw[c["ledger_path"]]),"DEMAND snapshot history/ledger pin")
                visible=d["visible_obligation_ids"]; inherited=d["inherited_user_turns"]
                ordered=[o["obl_id"] for o in obligations]
                require(isinstance(visible,list) and isinstance(inherited,dict) and visible==[i for i in ordered if i in visible]
                        and not set(visible)&set(inherited) and set(visible)|set(inherited)==set(ordered),"DEMAND snapshot obligation coverage")
                for o in obligations:
                    if o["obl_id"] in inherited:
                        n=inherited[o["obl_id"]]
                        require(type(n) is int and 1<=n<len(turns) and o["clause"] in turns[n-1],"inherited obligation lacks earlier source")
                obligations=[o for o in obligations if o["obl_id"] in visible]
            expected=[("OBL","|".join(o[k] for k in ("kind","slot","clause"))) for o in obligations]
            require(all(o["clause"] in x["request"] for o in obligations) and fields[2:]==expected,"DEMAND OBL order and verbatim final-turn clauses; extensions require the pinned importer")
        elif op=="SYNTH":
            require({"operation","mode","request","obligations","facts","hypotheses"}<=set(x)<={"operation","mode","request","obligations","facts","hypotheses","parsed_records","constraints"}
                    and x["mode"] in ("solve","sensitivity","falsify","verify") and isinstance(x.get("constraints",{}),dict),"SYNTH input fields")
            if rid in declared_prefixes:
                h=declared_prefixes[rid]; n=h["user_turn"]
                require(type(n) is int and 1<=n<=len(turns) and all(type(e["first_visible_turn"]) is int and e["first_visible_turn"]>=1 for e in docs[cid].values()),"prefix turn and visibility")
                require(all("first_visible_revision" not in e or (type(e["first_visible_revision"]) is int and e["first_visible_revision"]>0) for e in docs[cid].values()),"invalid exhibit revision")
                visible_docs={k:v for k,v in docs[cid].items() if v["first_visible_turn"]<=n and v.get("first_visible_revision",1)<=h["revision"]}
                require(set(evidence)<=visible_docs.keys(),"SYNTH cites future exhibit")
                turns=turns[:n];ledger=parsed[h["ledger_path"]]
                aa,ff=verify_ledger(ledger,visible_docs,turns)
            obs=[{k:o[k] for k in ("kind","slot","clause")} for o in ledger["obligations"]]
            require(x["request"]=="\n\n".join(turns) and x["obligations"]==obs and all(any(o["clause"] in t for t in turns) for o in obs),
                    "canonical SYNTH request or obligations")
            excluded={d["fact_id"] for d in ledger["fact_dispositions"] if d["state"]=="ruled_out"}
            visible=[f for f in ff.values() if f["fact_id"] not in excluded]
            require(len(x["facts"])==len(visible) and x["hypotheses"]==ledger["hypotheses"],"SYNTH complete visible facts/hypotheses")
            for f,source in zip(x["facts"],visible):
                a=aa[source["atom_id"]]
                require(all(f.get(k)==source.get(k) for k in ("status","replaced_span","qualifier_span")), "SYNTH cannot lose fact status or source modifiers")
                require({"fact_id","attribute","pointer","line"}<=set(f)<={"fact_id","attribute","pointer","status","replaced_span","qualifier_span","line"}
                        and all(f[k]==source.get(k) for k in f if k!="line") and f["line"]==a["text"] and a["exhibit_id"] in evidence
                        and pointer(f["line"],f["pointer"]),"SYNTH requires exact owning atom text/projection")
            ds=x.get("parsed_records",[]); parsed_names=index(ds,"name")
            require(all(keys(d,"name columns row_count") and d["name"] in evidence and type(d["row_count"]) is int and d["row_count"]>=0 and
                        isinstance(d["columns"],list) and all(text(k) for k in d["columns"]) for d in ds),"SYNTH parsed-record descriptor")
            kernel(y,{f["fact_id"] for f in visible},turns,parsed_names); stateful.append(rid)
        else:
            mode=x.get("mode")
            if mode=="progress":
                require(keys(x,"operation mode language event previous") and x["language"]==c["language"] and
                        keys(x["event"],"type revision data") and x["event"]["type"] in
                        "request.accepted plan sources.registered source.read tension.raised fact.ruled_out tension.resolved tension.open kernel.bound kernel.executed controls.checked finding hypotheses.tested steer.received revision.created render.updated side.answered stop.accepted assistant.reply obligation.held gate".split() and
                        isinstance(x["previous"],str) and "\n" not in y,"CHAT progress event")
                stateful.append(rid); continue
            require(mode in (None,"present") and isinstance(x["messages"],list) and x["messages"] and
                    x["messages"]==msgs[:len(x["messages"])] and x["messages"][-1]["role"]=="user" and
                    len(x["messages"])<len(msgs) and isinstance(x["verified_state"],dict),"causal CHAT prefix")
            following=msgs[len(x["messages"])]["content"]
            if mode is None:
                require(keys(x,"operation messages verified_state tool_context") and keys(x["tool_context"],"allowed_tools required") and
                        isinstance(x["tool_context"]["allowed_tools"],list) and type(x["tool_context"]["required"]) is bool and y==following,"CHAT completion/tool context")
            else:
                require(keys(x,"operation mode messages verified_state audience format") and text(following),"CHAT present input/fallback")
                parts=parse(y);require(isinstance(parts,list) and len(parts)>=2,"portable CHAT header + blocks")
                h,*blocks=parts
                require(keys(h,"schema language audience purpose result_state fallback") and h["schema"]==x["format"]=="craftly.alphabet.presentation.reference.v1"
                        and (h["language"],h["audience"],h["fallback"])==(c["language"],x["audience"],"answer") and text(h["purpose"]) and
                        h["result_state"] in ("RELEASE","PARTIAL","HOLD"),"CHAT presentation header")
                obids={o["obl_id"] for o in ledger["obligations"]}
                require(unique([b["id"] for b in blocks]) and all(keys(b,"id type obligation_ids content") and text(b["id"]) and
                        b["type"] in "heading paragraph list metric metric_group comparison_bar table chart math diagram status callout timeline workflow artifact clarification action_list".split()
                        and refs(b["obligation_ids"],obids) and isinstance(b["content"],dict) for b in blocks),"CHAT presentation block")
                stateful.append(rid)

    location = "coverage.json"
    dedup=cov.get("deduplicated_projections",[])
    shared=defaultdict(set)
    if isinstance(dedup,list):
        for d in dedup:
            if isinstance(d,dict) and "shared_row_id" in d:
                require(d["case_id"] in by and d["shared_row_id"] in ids and ids[d["shared_row_id"]]["operation"]==d["operation"],"unknown shared projection")
                shared[d["case_id"]].add(d["operation"])
    for cid,c in by.items():
        location = cid
        present=by_role[cid]|shared[cid]
        chk=checks[cid]
        omissions={v["operation"] for v in chk.get("reference_only",[]) if isinstance(v,dict) and text(v.get("reason")) and v.get("operation") in roles}
        notes=chk.get("projection_notes",{})
        if isinstance(notes,dict): omissions.update(k for k,v in notes.items() if k in roles and text(v))
        complete(bool(present or omissions),"case has no role projection or explained hold: "+cid)
        for op in ("CHAT","DEMAND"):
            if ledgers[cid] is not None or op=="CHAT":
                complete(op in present|omissions, "missing "+op+" projection or documented disposition: "+cid)
        for aid in {f["atom_id"] for f in facts[cid].values() if f["origin"]=="extract_v1"}:
            complete(aid in read_atoms[cid,"EXTRACT"] or "EXTRACT" in shared[cid]|omissions, "missing eligible EXTRACT: "+cid+"/"+aid)
        if chk.get("executions"): complete("SYNTH" in present|omissions,"executed case lacks a SYNTH projection/disposition: "+cid)
    location = "coverage.json"
    complete(bool(rows),"no role candidates")
    require(cov.get("authoring_revision")=="r11.2-v21" and type(cov["reference_complete"]) is bool,"coverage authoring revision or completion state")
    if "counts" in cov:
        require(all(type(cov["counts"].get(k)) is int and cov["counts"][k]==v for k,v in counts.items()),"coverage counts disagree with saved rows")
    for k,v in [("core_situations",len(core)),("linked_variants",len(cases)-len(core))]:
        if k in cov:require(type(cov[k]) is int and cov[k]==v,"declared "+k+" disagrees with cases")
    if isinstance(cov.get("role_yield"),dict):
        actual=Counter((r["family"],r["operation"]) for r in rows)
        families=Counter(c["family"] for c in cases)
        for family,item in cov["role_yield"].items():
            if isinstance(item,dict) and "rows" in item and "case_count" in item:
                require(family in families and item["case_count"]==families[family] and
                        all(item["rows"].get(op,0)==actual[family,op] for op in roles),"role yield/family denominator disagrees")
    gates={"G"+str(i) for i in range(1,7)}
    require(set(cov["gates"])==gates,"expected exactly G1 through G6")
    cp_to_case={c["checks_path"]:c["id"] for c in cases}
    for gate in sorted(gates):
        location = "coverage.json/" + gate
        entry=cov["gates"][gate];status=entry["status"]
        require(status in ("pass","fail","pending","not_applicable"),"unknown gate status")
        if status!="pass":
            missing.append(gate+"="+status);continue
        cited=set(); evidence=entry["evidence"]
        require(isinstance(evidence,list) and evidence and unique(evidence),"missing/duplicate gate evidence")
        for path in evidence:
            require(path in cp_to_case,"gate evidence must be an actual case checks.json")
            rec=checks[cp_to_case[path]]["gate_receipts"][gate]; affected=rec["row_ids"]
            require(text(rec["observed"]) and text(rec["negative_control_witness"]) and refs(affected,ids) and unique(affected),"invalid gate witness or foreign row")
            cited.update(affected)
        require(cited and (gate!="G2" or cited==ids.keys()),"gate coverage: "+gate)
    # Validate deep substitutes after the G5 observations and affected role rows.
    g5=cov["gates"]["G5"]
    def deep_primary(c):
        if c["difficulty"]=="hard": return True
        if (c["difficulty"] not in ("complex","impossible") or g5["status"]!="pass"
                or c["checks_path"] not in g5["evidence"]): return False
        cid=c["id"]; ledger=ledgers[cid]
        affected=checks[cid]["gate_receipts"]["G5"]["row_ids"]
        if not ledger or not any(ids[r]["case_id"]==cid for r in affected): return False
        evidence={"delivered":"delivered_ref","held":"witness","out_of_scope":"witness"}
        states=set()
        for ob in ledger["obligations"]:
            state=ob.get("state")
            if state not in evidence or not text(ob.get(evidence[state])): return False
            states.add(state)
        status=c["status"]
        if ledger["gate"]!=status: return False
        if status=="HOLD": return "held" in states
        if status=="PARTIAL": return {"held","delivered"}<=states
        return status=="RELEASE" and c["difficulty"]=="complex" and "delivered" in states and "held" not in states
    easy={dossiers[c["id"]] for c in core if c["difficulty"]=="easy"}
    moderate={dossiers[c["id"]] for c in core if c["difficulty"]=="moderate"}
    deep={dossiers[c["id"]] for c in core if deep_primary(c)}
    # Three distinct tiers need at most three representatives from each set.
    from itertools import islice
    location = "coverage.json/G5"
    depth_samples = set(islice(deep, 3))
    complete(any(a!=b and depth_samples.difference((a,b)) for a in islice(easy,3) for b in islice(moderate,3)),
             "G5 requires distinct easy, moderate and hard-depth core dossiers with case-local closure for a deep substitute")
    if not cov["reference_complete"]: missing.append("reference_complete=false")
    if missing:
        raise ValueError("incomplete reference: " + "; ".join(missing[:12]))
    return parsed
