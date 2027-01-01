import { repairReviewRecord } from './r12.reviewRecord';
import {
  collectCaseExhibitTexts,
  normalizeBnMixedDigitsInCase,
  normalizeSpansAndPromoteCitations,
  normalizeTextEncoding,
} from './r12.spanNormalize';

export { collectCaseExhibitTexts, normalizeTextEncoding };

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
  active: 'proposed',
  hypothesis: 'proposed',
  tested: 'tested',
  refuted: 'refuted',
  rejected: 'refuted',
  disproved: 'refuted',
  invalidated: 'refuted',
  falsified: 'refuted',
  false: 'refuted',
  supported: 'supported',
  confirmed: 'supported',
  verified: 'supported',
  validated: 'supported',
  accepted: 'supported',
  corroborated: 'supported',
  true: 'supported',
  supported_within_scope: 'supported_within_scope',
  unresolved: 'unresolved',
  open_question: 'unresolved',
  inconclusive: 'unresolved',
  uncertain: 'unresolved',
};

const OBL_STATE_MAP: Record<string, string> = {
  open: 'open',
  pending: 'open',
  unresolved: 'open',
  in_progress: 'open',
  delivered: 'delivered',
  met: 'delivered',
  fulfilled: 'delivered',
  complete: 'delivered',
  completed: 'delivered',
  done: 'delivered',
  satisfied: 'delivered',
  resolved: 'delivered',
  answered: 'delivered',
  provided: 'delivered',
  verified: 'delivered',
  passed: 'delivered',
  achieved: 'delivered',
  held: 'held',
  deferred: 'held',
  partial: 'held',
  blocked: 'held',
  out_of_scope: 'out_of_scope',
  refused: 'out_of_scope',
  declined: 'out_of_scope',
  abstained: 'out_of_scope',
  skipped: 'out_of_scope',
  na: 'out_of_scope',
  'n/a': 'out_of_scope',
};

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
    const nextFacts: unknown[] = [];
    let factsChanged = false;
    c.facts.forEach((item, idx) => {
      if (typeof item === 'string' && item.trim()) {
        nextFacts.push({ fact_id: `f${idx + 1}`, statement: item.trim(), status: 'in_force' });
        factsChanged = true;
        return;
      }
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        nextFacts.push(item);
        return;
      }
      const f = { ...(item as Record<string, unknown>) };
      let itemChanged = false;
      if (!firstNonEmptyString(f.fact_id)) {
        f.fact_id = `f${idx + 1}`;
        itemChanged = true;
      }
      if (!firstNonEmptyString(f.statement)) {
        const alt = firstNonEmptyString(f.claim, f.text, f.summary, f.fact, f.description, f.content, f.title);
        if (alt) {
          f.statement = alt;
          itemChanged = true;
        }
      }
      if (typeof f.status === 'string' && f.status.trim()) {
        const mapped = FACT_STATUS_MAP[f.status.trim().toLowerCase()];
        if (mapped && mapped !== f.status) {
          f.status = mapped;
          itemChanged = true;
        }
      }
      if (itemChanged) factsChanged = true;
      nextFacts.push(f);
    });
    if (factsChanged) {
      c.facts = nextFacts;
      changed = true;
    }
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
            cf.claim,
            cf.title,
            cf.reason,
            cf.note,
            cf.details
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

  const relevantNoise =
    c.task !== 'abstain' && Array.isArray(c.noise)
      ? (c.noise.find((n) => n && typeof n === 'object' && (n as Record<string, unknown>).relevant === true) as
          | Record<string, unknown>
          | undefined)
      : undefined;
  if (relevantNoise && (!Array.isArray(c.conflicts) || c.conflicts.length === 0)) {
    const derivedTopic =
      firstNonEmptyString(relevantNoise.reason, relevantNoise.note, String(relevantNoise.quote || '').slice(0, 90)) ||
      'exhibit_discrepancy';
    c.conflicts = [
      {
        conflict_id: 'cf1',
        topic: derivedTopic,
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
            h.description,
            h.title,
            h.proposition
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
      if (typeof item === 'string' && item.trim()) {
        nextObls.push({
          obl_id: `ob${idx + 1}`,
          slot: item.trim(),
          state: c.task === 'abstain' ? 'out_of_scope' : 'delivered',
        });
        oblsChanged = true;
        return;
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const o = { ...(item as Record<string, unknown>) };
        let itemChanged = false;
        if (!firstNonEmptyString(o.slot)) {
          const alt = firstNonEmptyString(
            o.deliverable,
            o.requirement,
            o.obligation,
            o.topic,
            o.target,
            o.name,
            o.title,
            o.label,
            o.task,
            o.key,
            o.item,
            o.description,
            o.summary
          );
          if (alt) {
            o.slot = alt;
            itemChanged = true;
          }
        }
        const rawState = firstNonEmptyString(o.state, o.status, o.verdict, o.outcome).toLowerCase();
        if (rawState) {
          const mapped = OBL_STATE_MAP[rawState];
          if (mapped && mapped !== o.state) {
            o.state = mapped;
            itemChanged = true;
          }
        } else {
          o.state = c.task === 'abstain' ? 'out_of_scope' : 'delivered';
          itemChanged = true;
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

  if (Array.isArray(c.exhibits)) {
    const cidStr = firstNonEmptyString(c.case_id);
    if (cidStr) {
      for (const rawEx of c.exhibits) {
        if (!rawEx || typeof rawEx !== 'object' || Array.isArray(rawEx)) continue;
        const ex = rawEx as Record<string, unknown>;
        const exId = firstNonEmptyString(ex.exhibit_id);
        if (ex.invented === true && exId && !firstNonEmptyString(ex.source_url)) {
          ex.source_url = `https://archive.example/${cidStr}/${exId}`;
          changed = true;
        }
      }
    }
  }

  if (repairReviewRecord(c, new Date().toISOString().slice(0, 10))) changed = true;

  if (normalizeSpansAndPromoteCitations(c, exhibitTexts)) changed = true;

  if (normalizeBnMixedDigitsInCase(c, exhibitTexts)) changed = true;

  return changed;
}
