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
