import type { QueueItem } from '../../uploadZone.types';

/** Shows, on an accepted upload, how many cases the R12.5 replay check will refuse once it is enforced. */
export function ReplayWarning({ item }: { item: QueueItem }) {
  const replay = item.status === 'uploaded' ? item.r12Summary?.replay : undefined;
  if (!replay || replay.failed_cases === 0) return null;
  const from = replay.enforced_from.slice(0, 10);
  const first = (replay.reasons[0] ?? '').replace(/^Case /, '');
  const text = `Replay check: ${replay.failed_cases} of ${replay.checked_cases} cases would be refused from ${from}. ${first}`;
  return (
    <p className="text-[11px] text-amber-700 truncate" title={replay.reasons.join('\n')}>
      {text}
    </p>
  );
}
