"""Aggregate author guidance from the same index transaction as case admission."""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sqlite3
import unicodedata

VERSION = "v1"
KEYWORDS = {
    "reconciliation": ("reconcile","reconciliation","reconciling","পুনর্মিলন","মিলিয়ে","মিলিয়ে","সমন্বয়"),
    "authorization": ("authority","authorize","authorisation","approval","authorization","অনুমোদন","কর্তৃপক্ষ"),
    "deadline": ("deadline","cutoff","cut off","সময়সীমা","সময়সীমা"),
    "cash_flow": ("cash flow","liquidity","নগদ প্রবাহ","তারল্য"),
    "procurement": ("procurement","tender","দরপত্র","ক্রয়","ক্রয়"),
    "statistical_uncertainty": ("confidence interval","uncertainty","variance","অনিশ্চয়তা","অনিশ্চয়তা"),
    "counterexample": ("counterexample","falsify","falsification","প্রতিউদাহরণ","বিপরীত উদাহরণ"),
    "optimization": ("optimization","optimisation","optimize","minimize","maximize","সর্বনিম্ন","সর্বাধিক"),
    "spreadsheet": ("spreadsheet","worksheet","workbook","xlsx","স্প্রেডশিট"),
    "source_comparison": ("conflicting","contradiction","compare","divergence","তুলনা","পরস্পরবিরোধী"),
    "document_drafting": ("draft","memorandum","minutes","খসড়া","কার্যবিবরণী"),
    "explanation": ("explain","analogy","teach","ব্যাখ্যা","বুঝিয়ে","বুঝিয়ে"),
}
AXES = ("track","language","difficulty","family","domain","keyword")
DEFAULT_TARGETS = [{"id":f"{t}-{l}-{d}", "where":{"track":t,"language":l,"difficulty":d}, "min_roots":1}
                   for t in ("office","discovery","learning") for l in ("bn","en")
                   for d in ("easy","moderate","hard","complex","impossible")]


def words(s):
    s = unicodedata.normalize("NFC", str(s)).casefold()
    return " ".join("".join(c if unicodedata.category(c)[:1] in {"L","M","N"} else " "
                            for c in s).split())


def label(s):
    terms=words(s or "unspecified").replace(" ","_")
    return terms[:96] or "unspecified"


def ensure_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS coverage_roots(
        cid TEXT PRIMARY KEY REFERENCES div_cases(cid), track TEXT, language TEXT, difficulty TEXT,
        family TEXT, domain TEXT, keywords TEXT)""")
    db.execute("CREATE TABLE IF NOT EXISTS coverage_version(version TEXT PRIMARY KEY)")
    db.execute("INSERT INTO coverage_version SELECT ? WHERE NOT EXISTS(SELECT 1 FROM coverage_version)", (VERSION,))
    if db.execute("SELECT version FROM coverage_version").fetchall() != [(VERSION,)]:
        raise RuntimeError("coverage index version differs; rebuild from originals")


def record_cases(db, batch_id, cases):
    for c in cases:
        if c.get("parent_case_id") is not None:
            continue
        fields = [c.get("domain",""), c.get("family","")]
        fields.extend(m.get("content","") for m in c.get("messages",[]) if m.get("role")=="user")
        text = " " + words(" ".join(str(x) for x in fields)) + " "
        tags = [tag for tag, phrases in KEYWORDS.items() if any(" "+words(p)+" " in text for p in phrases)]
        db.execute("INSERT INTO coverage_roots VALUES (?,?,?,?,?,?,?)",
                   (c["id"], *(label(c.get(k)) for k in AXES[:-1]), json.dumps(tags)))


def snapshot(database, *, targets=None, limit=12, after_family="", after_domain=""):
    """Read-only coherent snapshot. targets are maintainer-configured minimum unique primary cases."""
    limit=int(limit)
    if not 1 <= limit <= 200:
        raise ValueError("limit must be 1..200")
    rules=DEFAULT_TARGETS if targets is None else targets
    if not isinstance(rules,list) or len(rules)>500:
        raise ValueError("invalid configured coverage goals")
    goals=[]
    for r in rules:
        cond=r.get("where")
        if (not isinstance(cond,dict) or not cond or set(cond)-set(AXES) or
                type(r.get("min_roots")) is not int or r["min_roots"]<=0 or
                not isinstance(r.get("id"),str) or not r["id"] or
                any(not isinstance(x,str) or not x.strip() for x in cond.values())):
            raise ValueError("invalid coverage goal")
        goals.append(dict(id=r["id"],where={k:label(v) for k,v in cond.items()},minimum=r["min_roots"],observed=0))
    counts={k:Counter() for k in AXES}
    batches=total=roots=unique=0
    path=Path(database)
    if path.exists():
        db=sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True,timeout=15)
        try:
            db.execute("BEGIN")
            if db.execute("SELECT version FROM coverage_version").fetchall()!=[(VERSION,)]:
                raise RuntimeError("coverage revision mismatch")
            batches=db.execute("SELECT count(*) FROM div_archives").fetchone()[0]
            total,roots=db.execute("SELECT count(*),coalesce(sum(is_root),0) FROM div_cases").fetchone()
            if roots!=db.execute("SELECT count(*) FROM coverage_roots").fetchone()[0]:
                raise RuntimeError("coverage incomplete; rebuild inventory")
            for row in db.execute("""WITH keep AS
                (SELECT min(rowid) chosen FROM div_cases WHERE is_root=1 GROUP BY norm)
                SELECT c.track,c.language,c.difficulty,c.family,c.domain,c.keywords
                FROM keep JOIN div_cases d ON d.rowid=keep.chosen JOIN coverage_roots c ON c.cid=d.cid"""):
                unique+=1
                item=dict(zip(AXES[:-1],row[:-1]))
                tags=json.loads(row[-1])
                for k,v in item.items():counts[k][v]+=1
                counts["keyword"].update(tags)
                for g in goals:
                    if all((v in tags if k=="keyword" else item[k]==v) for k,v in g["where"].items()):
                        g["observed"]+=1
        finally:
            db.close()
    def page(axis,cursor):
        keys=sorted(k for k in counts[axis] if k>cursor)
        return {"items":[{"name":k,"roots":counts[axis][k]} for k in keys[:limit]],
                "distinct_labels":len(counts[axis]),"next_after":keys[limit-1] if len(keys)>limit else None}
    gaps=[{**g,"additional_roots":g["minimum"]-g["observed"]} for g in goals if g["observed"]<g["minimum"]]
    gaps.sort(key=lambda g:(g["observed"]/g["minimum"],-g["additional_roots"],g["id"]))
    return {"basis":"indexed TRAIN archive inventory; unique normalized primary cases",
            "archives":batches,"case_records":total,"independent_records":roots,"distinct_primary_cases":unique,
            "linked_variants":total-roots,"by_track":dict(counts["track"]),"by_language":dict(counts["language"]),
            "by_difficulty":dict(counts["difficulty"]),"families":page("family",after_family),"domains":page("domain",after_domain),
            "keyword_root_counts":dict(counts["keyword"].most_common()),"under_target_groups":len(gaps),
            "suggested_gaps":gaps[:limit],"policy":"illustrative_minimum_one_per_track_language_tier" if targets is None else "operator_targets",
            "guidance":"Select an under-target group and design a new decision, evidence pattern or solution method. Submit the ZIP for a fresh check."}


def mirror_snapshot(mirror_root, **kwargs):
    """Planning view of the watched disk. An incomplete view never advertises target gaps."""
    from mirror import current_store
    generation, state = current_store(Path(mirror_root))
    public = {k:state.get(k) for k in ("status","complete","stale","generation","zip_paths",
                                       "unique_archives","indexed_archives","duplicate_paths")}
    result = {"disk":public}
    if generation is not None:
        result["inventory"] = snapshot(generation / "diversity.sqlite", **kwargs)
        if not state.get("complete"):
            result["inventory"].update(suggested_gaps=[],under_target_groups=None,
                                       guidance="Wait for the complete TRAIN inventory or resolve its indexing exceptions.")
    return result


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    g=p.add_mutually_exclusive_group(required=True)
    g.add_argument("--store",type=Path)
    g.add_argument("--mirror",type=Path)
    p.add_argument("--targets",type=Path)
    p.add_argument("--limit",default=12,type=int)
    p.add_argument("--after-family",default="")
    p.add_argument("--after-domain",default="")
    a=p.parse_args()
    opts=dict(targets=json.loads(a.targets.read_text()) if a.targets else None,limit=a.limit,
              after_family=a.after_family,after_domain=a.after_domain)
    result=mirror_snapshot(a.mirror, **opts) if a.mirror else snapshot(a.store/"diversity.sqlite", **opts)
    print(json.dumps(result,ensure_ascii=False))
