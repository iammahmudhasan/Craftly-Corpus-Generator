import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { problemsForAi } from '../../refusedProblems.model';
import { isTemplatedRefusal } from '../../uploadDiagnostics.model';
import type { QueueItem } from '../../uploadZone.types';

/** On a refused ZIP: copies every problem at once, worded for the AI that made it. */
export function RefusedProblems({ item }: { item: QueueItem }) {
  const [copied, setCopied] = useState(false);
  const problems = item.status === 'failed' ? item.problems ?? [] : isTemplatedRefusal(item.reason) ? [item.reason ?? ''] : [];
  if (problems.length === 0) return null;
  const copy = () =>
    navigator.clipboard?.writeText(problemsForAi(item.file.name, problems)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }, () => undefined);
  const count = problems.length === 1 ? '1 problem' : `all ${problems.length} problems`;
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="mt-1.5 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-left text-[11px] font-semibold text-black transition-colors hover:border-black"
    >
      {copied ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{copied ? 'Copied, now paste it' : `Copy ${count} for your AI`}</span>
    </button>
  );
}
