import { useState } from 'react';
import { Check, Copy, FileCheck2 } from 'lucide-react';
import { checkerRequest, uncheckedItems, uncheckedSummary } from '../../checkerNotice.model';
import type { QueueItem } from '../../uploadZone.types';

const BUTTON = 'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 text-[12px] font-semibold text-black transition-colors hover:border-black';

/** Before the upload starts: which ZIPs corpus_check.py did not pass, and what to do (docs/decisions/0053). */
export function CheckerNotice({ queue }: { queue: readonly QueueItem[] }) {
  const [copied, setCopied] = useState(false);
  const items = uncheckedItems(queue);
  if (items.length === 0) return null;
  const waiting = items.some((i) => i.status === 'queued');
  const copy = () =>
    navigator.clipboard?.writeText(checkerRequest()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }, () => undefined);
  return (
    <section aria-label="Checker" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-[13px] leading-relaxed text-black">
      <p className="font-semibold">{uncheckedSummary(items)}</p>
      <p className="mt-1">
        Attach corpus_check.py to the AI chat that made the ZIP and paste the message below. It finds every problem at once.
        {waiting && ' A waiting ZIP has passed the check of this page, so you can still upload it.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy()} className={BUTTON}>
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          {copied ? 'Copied, now paste it' : 'Copy the message for your AI'}
        </button>
        <a href="/corpus_check.py" download="corpus_check.py" className={BUTTON}>
          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> Download the checker
        </a>
      </div>
    </section>
  );
}
