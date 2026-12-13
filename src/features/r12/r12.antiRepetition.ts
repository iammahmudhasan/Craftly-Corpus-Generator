const OLD_DISTRACTOR_RE =
  /DEFAULT_LIMIT\s*=\s*\d+[\s\S]{0,120}?def\s+clamp_(?:tariff_rules|relay_trip|dose_guard|ledger_post|dispatch_opt|cache_evict|wal_replay|rate_quota|hs_lookup|breaker_sync|pkce_store|webhook_sig|otdr_filter|vlan_route|fx_close|edi_parser|audit_sink|bess_soc|assay_qc|flow_solver|worker_policy_\d+)\(/;

const RIGID_INSPECTION_LINE_RE = /^Inspection Note REC-\d+-\d+:\s*Sector\s+/gm;

/**
 * Rejects #6398/#6401 long-document monoculture: constant +1.1 linear table steps,
 * >=35% pipe-delimited lines on >=50,000-char docs, and flooded Inspection Note templates.
 */
export function checkAntiRepetitionExhibit(
  cid: string,
  exId: string,
  text: string,
  ext: string
): string | null {
  if (!text || text.length < 25_000) return null;

  const lines = text.split('\n');
  const nonEmptyLines = lines.filter((ln) => ln.trim().length > 0);
  if (ext !== '.csv' && text.length >= 50_000 && nonEmptyLines.length > 0) {
    let pipeLines = 0;
    for (const ln of nonEmptyLines) {
      if (ln.includes('|')) pipeLines += 1;
    }
    if (pipeLines / nonEmptyLines.length >= 0.35) {
      return `Case ${cid}/${exId}: >=35% pipe-delimited lines in >=50K long exhibit; author >=60% narrative prose clauses/memos with <20% tables`;
    }
  }

  let linearPlusOneOneRun = 0;
  let prevTableVal: number | null = null;
  for (const ln of lines) {
    const t = ln.trim();
    if (!t.startsWith('|') || /^\|[\s:-]+\|/.test(t)) {
      linearPlusOneOneRun = 0;
      prevTableVal = null;
      continue;
    }
    const cells = t
      .split('|')
      .map((c) => c.trim())
      .filter(Boolean);
    const nums = cells
      .map((c) => (/^-?\d+(?:\.\d+)?$/.test(c) ? Number(c) : NaN))
      .filter((n) => Number.isFinite(n));
    const metric = nums[0];
    if (metric !== undefined) {
      if (prevTableVal !== null && Math.abs(metric - prevTableVal - 1.1) < 0.005) {
        linearPlusOneOneRun += 1;
        if (linearPlusOneOneRun >= 6) {
          return `Case ${cid}/${exId}: synthetic constant +1.1 linear table progression detected; use realistic non-linear data`;
        }
      } else {
        linearPlusOneOneRun = 1;
      }
      prevTableVal = metric;
    } else {
      linearPlusOneOneRun = 0;
      prevTableVal = null;
    }
  }

  const inspectionMatches = text.match(RIGID_INSPECTION_LINE_RE);
  if (inspectionMatches && inspectionMatches.length >= 10) {
    return `Case ${cid}/${exId}: repetitive "Inspection Note REC-..." log template flood (${inspectionMatches.length}x); use varied prose/memos`;
  }
  return null;
}

/**
 * Rejects old saturated #6401 distractor repos cloning DEFAULT_LIMIT + clamp_<old_module>.
 */
export function checkAntiRepetitionPrograms(
  cid: string,
  members: Map<string, Uint8Array>
): string | null {
  const prefix = `programs/${cid}/`;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let hits = 0;
  for (const [path, bytes] of members.entries()) {
    if (!path.startsWith(prefix) || !path.endsWith('.py')) continue;
    const text = decoder.decode(bytes);
    if (OLD_DISTRACTOR_RE.test(text)) {
      hits += 1;
      if (hits >= 3) {
        return `Case ${cid}: saturated old distractor repo template detected (DEFAULT_LIMIT + clamp_*); use diverse domain modules from latest R12.1 prompt`;
      }
    }
  }
  return null;
}

/**
 * Rejects batches with >=5 open-license web_page cases pinned to a single URL.
 */
export function checkAntiRepetitionOpenSeedMonoculture(openWebUrls: string[]): string | null {
  if (openWebUrls.length >= 5 && new Set(openWebUrls).size === 1) {
    return `Batch has ${openWebUrls.length} open-license cases all pinned to one URL (${openWebUrls[0]}); diversify across multiple sources/licences`;
  }
  return null;
}
