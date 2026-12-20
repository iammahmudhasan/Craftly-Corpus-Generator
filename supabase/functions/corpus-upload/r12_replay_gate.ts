// Phase-in of the R12.5 replay gate: until R12_REPLAY_ENFORCE_FROM a failing case is only
// reported (summary.replay and a warning on the upload); from that moment it blocks the upload.
// Shared byte for byte with the edge copy (r12_replay_gate.ts).
import { validateCaseReplay } from './r12_replay.ts';

export const R12_REPLAY_ENFORCE_FROM = '2026-12-27T00:00:00Z';

export type ReplayTracker = { checked: number; failed: number; reasons: string[]; exactChars: number };
export type ReplaySummary = { checked_cases: number; failed_cases: number; reasons: string[]; enforced_from: string };

export const newReplayTracker = (): ReplayTracker => ({ checked: 0, failed: 0, reasons: [], exactChars: 0 });

export const replayEnforced = (now: number = Date.now()): boolean => now >= Date.parse(R12_REPLAY_ENFORCE_FROM);

/** Replays one case; returns the defect to refuse the upload with once enforced, otherwise null. */
export function trackCaseReplay(
  t: ReplayTracker,
  cid: string,
  task: string,
  c: Record<string, unknown>,
  exhibitTexts: Map<string, string>,
  now: number = Date.now()
): string | null {
  const r = validateCaseReplay(cid, task, c, exhibitTexts);
  t.checked += 1;
  t.exactChars += r.exactChars;
  if (!r.error) return null;
  t.failed += 1;
  if (t.reasons.length < 3) t.reasons.push(r.error);
  return replayEnforced(now) ? r.error : null;
}

export const replaySummary = (t: ReplayTracker): ReplaySummary => ({
  checked_cases: t.checked,
  failed_cases: t.failed,
  reasons: t.reasons,
  enforced_from: R12_REPLAY_ENFORCE_FROM,
});
