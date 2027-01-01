import type { QueueItem } from './uploadZone.types';

/**
 * ZIPs that wait or were refused, and that the checker did not pass. One that passed the short checker is
 * usually fine, so it is named only once it was refused.
 */
export const uncheckedItems = (queue: readonly QueueItem[]): QueueItem[] =>
  queue.filter((i) => !!i.checker && i.checker !== 'passed' && (i.status === 'failed' || (i.status === 'queued' && i.checker !== 'partial')));

/** "2 were not checked, 1 has problems the checker already named." */
export function uncheckedSummary(items: readonly QueueItem[]): string {
  const n = (state: string) => items.filter((i) => i.checker === state).length;
  const zips = (k: number, one: string, many: string) => (k ? `${k} ${k === 1 ? `ZIP ${one}` : `ZIPs ${many}`}` : '');
  return [
    zips(n('missing'), 'was not checked with the current corpus_check.py', 'were not checked with the current corpus_check.py'),
    zips(n('partial'), 'passed only the short or an older checker', 'passed only the short or an older checker'),
    zips(n('failed'), 'still has problems the checker found', 'still have problems the checker found'),
    zips(n('changed'), 'was changed after the check', 'were changed after the check'),
  ].filter(Boolean).join(', ') + '.';
}

/** What a member pastes into the chat that made the ZIP, with corpus_check.py attached. */
export const checkerRequest = (): string =>
  [
    'I attached corpus_check.py. Use this file, not an older copy.',
    'Put the batch back into the folder work/ and run: python3 corpus_check.py finish work/ corpus.zip',
    'Fix every line it prints, look for the same mistake in the other cases, and run it again until the last line is PASS. Do not drop cases and do not invent a source, a date or a number.',
    'Then attach corpus.zip exactly as the program wrote it. If you cannot run Python here, say so.',
  ].join('\n');
