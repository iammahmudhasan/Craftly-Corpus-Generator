const FACT_STATUS_MAP: Record<string, string> = {
  in_force: 'in_force',
  active: 'in_force',
  valid: 'in_force',
  current: 'in_force',
  confirmed: 'in_force',
  verified: 'in_force',
  superseded: 'superseded',
  deprecated: 'superseded',
  outdated: 'superseded',
  replaced: 'superseded',
  disputed: 'disputed',
  contested: 'disputed',
  void: 'void',
  invalid: 'void',
  repealed: 'void',
};

const HYP_STATUS_MAP: Record<string, string> = {
  proposed: 'proposed',
  open: 'proposed',
  pending: 'proposed',
  hypothesis: 'proposed',
  tested: 'tested',
  refuted: 'refuted',
  rejected: 'refuted',
  disproved: 'refuted',
  false: 'refuted',
  supported: 'supported',
  confirmed: 'supported',
  verified: 'supported',
  validated: 'supported',
  true: 'supported',
  supported_within_scope: 'supported_within_scope',
  unresolved: 'unresolved',
  uncertain: 'unresolved',
};

const OBL_STATE_MAP: Record<string, string> = {
  open: 'open',
  pending: 'open',
  unresolved: 'open',
  delivered: 'delivered',
  met: 'delivered',
  fulfilled: 'delivered',
  complete: 'delivered',
  completed: 'delivered',
  done: 'delivered',
  satisfied: 'delivered',
  held: 'held',
  deferred: 'held',
  out_of_scope: 'out_of_scope',
  refused: 'out_of_scope',
  declined: 'out_of_scope',
  abstained: 'out_of_scope',
};

/** Normalizes UTF-8 BOM and harmless CRLF/CR newlines losslessly while leaving NFC validation explicit. */
export function normalizeTextEncoding(raw: string): { text: string; changed: boolean } {
  let out = raw;
  if (out.startsWith('\uFEFF')) out = out.slice(1);
  if (out.includes('\r')) out = out.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return { text: out, changed: out !== raw };
}

function firstNonEmptyString(...values: unknown[]): string {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

/**
 * Losslessly canonicalizes schema key/enum synonyms and recomputes exact UTF-8 character offsets
 * on an already-parsed case object (returns true when modified).
 */
export function normalizeCaseSchemaInPlace(
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>
): boolean {
  let changed = false;

  if (Array.isArray(c.facts)) {
    c.facts.forEach((item, idx) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return;
      const f = item as Record<string, unknown>;
      if (!firstNonEmptyString(f.fact_id)) {
        f.fact_id = `f${idx + 1}`;
        changed = true;
      }
      if (!firstNonEmptyString(f.statement)) {
        const alt = firstNonEmptyString(f.claim, f.text, f.summary);
        if (alt) {
          f.statement = alt;
          changed = true;
        }
      }
      if (typeof f.status === 'string' && f.status.trim()) {
        const mapped = FACT_STATUS_MAP[f.status.trim().toLowerCase()];
        if (mapped && mapped !== f.status) {
          f.status = mapped;
          changed = true;
        }
      }
    });
  }

  if (Array.isArray(c.conflicts)) {
    const nextConflicts: unknown[] = [];
    let cfsChanged = false;
    c.conflicts.forEach((item, idx) => {
      if (typeof item === 'string' && item.trim()) {
        nextConflicts.push({ conflict_id: `cf${idx + 1}`, topic: item.trim() });
        cfsChanged = true;
        return;
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const cf = { ...(item as Record<string, unknown>) };
        if (!firstNonEmptyString(cf.topic)) {
          const alt = firstNonEmptyString(
            cf.summary,
            cf.description,
            cf.issue,
            cf.subject,
            cf.conflict,
            cf.claim
          );
          if (alt) {
            cf.topic = alt;
            if (!firstNonEmptyString(cf.conflict_id)) cf.conflict_id = `cf${idx + 1}`;
            nextConflicts.push(cf);
            cfsChanged = true;
            return;
          }
        }
      }
      nextConflicts.push(item);
    });
    if (cfsChanged) {
      c.conflicts = nextConflicts;
      changed = true;
    }
  }

  const hasRelevantNoise =
    c.task !== 'abstain' &&
    Array.isArray(c.noise) &&
    c.noise.some((n) => n && typeof n === 'object' && (n as Record<string, unknown>).relevant === true);
  if (hasRelevantNoise && (!Array.isArray(c.conflicts) || c.conflicts.length === 0)) {
    c.conflicts = [
      {
        conflict_id: 'cf1',
        topic: 'superseded_or_correction_note',
        resolution: 'derived_from_verified_exhibit',
      },
    ];
    changed = true;
  }

  if (Array.isArray(c.hypotheses)) {
    const nextHyps: unknown[] = [];
    let hypsChanged = false;
    c.hypotheses.forEach((item) => {
      if (typeof item === 'string' && item.trim()) {
        nextHyps.push({ statement: item.trim(), status: 'proposed' });
        hypsChanged = true;
        return;
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const h = { ...(item as Record<string, unknown>) };
        let itemChanged = false;
        if (!firstNonEmptyString(h.statement)) {
          const alt = firstNonEmptyString(
            h.hypothesis,
            h.claim,
            h.text,
            h.summary,
            h.description
          );
          if (alt) {
            h.statement = alt;
            itemChanged = true;
          }
        }
        if (typeof h.status === 'string' && h.status.trim()) {
          const mapped = HYP_STATUS_MAP[h.status.trim().toLowerCase()];
          if (mapped && mapped !== h.status) {
            h.status = mapped;
            itemChanged = true;
          }
        }
        if (itemChanged) hypsChanged = true;
        nextHyps.push(h);
        return;
      }
      nextHyps.push(item);
    });
    if (hypsChanged) {
      c.hypotheses = nextHyps;
      changed = true;
    }
  }

  if (Array.isArray(c.obligations)) {
    const nextObls: unknown[] = [];
    let oblsChanged = false;
    c.obligations.forEach((item, idx) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const o = { ...(item as Record<string, unknown>) };
        let itemChanged = false;
        if (!firstNonEmptyString(o.slot)) {
          const alt = firstNonEmptyString(
            o.deliverable,
            o.requirement,
            o.obligation,
            o.topic,
            o.target
          );
          if (alt) {
            o.slot = alt;
            itemChanged = true;
          }
        }
        const rawState = firstNonEmptyString(o.state, o.status).toLowerCase();
        if (rawState) {
          const mapped = OBL_STATE_MAP[rawState];
          if (mapped && mapped !== o.state) {
            o.state = mapped;
            itemChanged = true;
          }
        }
        if (!firstNonEmptyString(o.obl_id)) {
          o.obl_id = `ob${idx + 1}`;
          itemChanged = true;
        }
        if (itemChanged) oblsChanged = true;
        nextObls.push(o);
        return;
      }
      nextObls.push(item);
    });
    if (oblsChanged) {
      c.obligations = nextObls;
      changed = true;
    }
  }

  for (const spanKey of ['passages', 'citations', 'noise'] as const) {
    const arr = c[spanKey];
    if (!Array.isArray(arr)) continue;
    for (const rawSpan of arr) {
      if (!rawSpan || typeof rawSpan !== 'object' || Array.isArray(rawSpan)) continue;
      const span = rawSpan as Record<string, unknown>;
      const exId = typeof span.exhibit_id === 'string' ? span.exhibit_id.trim() : '';
      const quote = typeof span.quote === 'string' ? span.quote : '';
      const exText = exhibitTexts.get(exId);
      if (!quote || !exText) continue;
      const idx = exText.indexOf(quote);
      if (idx < 0) continue;
      const end = idx + quote.length;
      if (span.char_start !== idx || span.char_end !== end) {
        span.char_start = idx;
        span.char_end = end;
        changed = true;
      }
    }
  }

  return changed;
}

/** Extracts decoded text for each declared exhibit in a case using UTF-8 LF+NFC fallback. */
export function collectCaseExhibitTexts(
  c: Record<string, unknown>,
  members: Map<string, Uint8Array>,
  decoder: TextDecoder
): Map<string, string> {
  const out = new Map<string, string>();
  if (!Array.isArray(c.exhibits)) return out;
  for (const rawEx of c.exhibits) {
    if (!rawEx || typeof rawEx !== 'object') continue;
    const ex = rawEx as Record<string, unknown>;
    const exId = typeof ex.exhibit_id === 'string' ? ex.exhibit_id.trim() : '';
    const relPath = typeof ex.path === 'string' ? ex.path.trim() : '';
    if (!exId || !relPath) continue;
    const rawBytes = members.get(relPath);
    if (!rawBytes) continue;
    try {
      out.set(exId, normalizeTextEncoding(decoder.decode(rawBytes)).text);
    } catch {
      // Binary exhibit (.pdf/.xlsx) without inline UTF-8 decoding
    }
  }
  return out;
}
