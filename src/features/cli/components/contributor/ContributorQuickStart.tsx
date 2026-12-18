import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { CliGuideStep } from '../../cli.types';

interface ContributorQuickStartProps {
  guide: CliGuideStep[];
  copiedTarget: string | null;
  onCopy: (target: string, text: string) => void;
}

/** Tabbed commands: set up, then upload an R12 archive or a coding task. */
export const ContributorQuickStart: React.FC<ContributorQuickStartProps> = ({ guide, copiedTarget, onCopy }) => {
  const [activeId, setActiveId] = useState(guide[0]?.id);
  const step = guide.find((g) => g.id === activeId) ?? guide[0];
  if (!step) return null;
  const target = `guide-${step.id}`;
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white">
      <div className="px-5 pt-5 sm:px-6">
        <h2 className="text-[15px] font-semibold text-black">Use your key</h2>
        <div role="tablist" className="mt-3 flex gap-5 overflow-x-auto border-b border-zinc-100">
          {guide.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={g.id === step.id}
              onClick={() => setActiveId(g.id)}
              className={`-mb-px shrink-0 border-b-2 pb-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                g.id === step.id ? 'border-black text-black' : 'border-transparent text-zinc-500 hover:text-black'
              }`}
            >
              {g.title}
            </button>
          ))}
        </div>
      </div>
      <div className="px-5 pb-5 pt-4 sm:px-6" role="tabpanel">
        <p className="text-[13px] text-zinc-600">{step.description}</p>
        <div className="mt-3 overflow-hidden rounded-xl bg-[#0b0b0d]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
            <span className="font-mono text-[11px] text-zinc-500">terminal</span>
            <button
              type="button"
              onClick={() => onCopy(target, step.code)}
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              {copiedTarget === target ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedTarget === target ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto px-4 py-4 font-mono text-[12px] leading-relaxed text-zinc-100">{step.code}</pre>
        </div>
      </div>
    </section>
  );
};
