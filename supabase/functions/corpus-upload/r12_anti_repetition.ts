const OLD_DISTRACTOR_RE =
  /DEFAULT_LIMIT\s*=\s*\d+[\s\S]{0,120}?def\s+clamp_(?:tariff_rules|relay_trip|dose_guard|ledger_post|dispatch_opt|cache_evict|wal_replay|rate_quota|hs_lookup|breaker_sync|pkce_store|webhook_sig|otdr_filter|vlan_route|fx_close|edi_parser|audit_sink|bess_soc|assay_qc|flow_solver|worker_policy_\d+)\(/;

const RIGID_INSPECTION_LINE_RE = /^Inspection Note REC-\d+-\d+:\s*Sector\s+/gm;

/**
 * Rejects #6398/#6401 long-document monoculture: constant +1.1 linear table steps,
 * >=35% pipe-delimited lines on >=50,000-char docs (a saved real page keeps its own tables), and flooded Inspection Note templates.
 */
export function checkAntiRepetitionExhibit(
  cid: string,
  exId: string,
  text: string,
  ext: string,
  realPage = false
): string | null {
  if (!text || text.length < 25_000) return null;

  const lines = text.split('\n');
  const nonEmptyLines = lines.filter((ln) => ln.trim().length > 0);
  if (!realPage && ext !== '.csv' && text.length >= 50_000 && nonEmptyLines.length > 0) {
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

const MIN_COMPRESSION_CHECK_BYTES = 30_000;
const MAX_EXHIBIT_COMPRESSION_RATIO = 5.0;

/**
 * The text the filler ratio is measured on: whitespace runs become one space and every Bangla
 * code point becomes one byte. Raw UTF-8 spends three bytes per Bangla letter with a repeating
 * lead byte, so genuine Bangla prose measured 4.6-7.7x raw (median 5.7x) but 2.3-3.9x here;
 * page layout whitespace (RFCs, saved web pages) no longer counts as repetition either.
 * Padded filler still measures 9-22x. Mirrored in static-suite/r12_anti_repetition.py.
 */
export function compressionSample(text: string): Uint8Array<ArrayBuffer> {
  const flat = text.replace(/\s+/g, ' ');
  const out: number[] = [];
  const enc = new TextEncoder();
  for (const ch of flat) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) out.push(cp);
    else if (cp >= 0x0980 && cp <= 0x09ff) out.push(0x80 + cp - 0x0980);
    else for (const b of enc.encode(ch)) out.push(b);
  }
  return new Uint8Array(out);
}

/** Measures the deflate ratio of long exhibits (>=30KB) on `compressionSample` and rejects >=5x filler. */
export async function checkExhibitCompressionRatio(
  cid: string,
  exId: string,
  rawBytes: Uint8Array,
): Promise<string | null> {
  if (rawBytes.byteLength < MIN_COMPRESSION_CHECK_BYTES || typeof CompressionStream !== 'function') {
    return null;
  }
  const sample = compressionSample(new TextDecoder('utf-8', { fatal: false }).decode(rawBytes));
  const stream = new CompressionStream('deflate');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(sample).then(() => writer.close());
  const compressed = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await writePromise;
  const ratio = sample.byteLength / Math.max(compressed.byteLength, 1);
  if (ratio >= MAX_EXHIBIT_COMPRESSION_RATIO) {
    return `Case ${cid}/${exId}: long exhibit compresses ${ratio.toFixed(1)}x (>=5x indicates machine-padded filler; use genuine non-repetitive prose)`;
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
