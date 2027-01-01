import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { CliGuideStep, CliGuideTab } from '../cli.types';

interface CliGuideTabsProps {
  title: string;
  tabs: CliGuideTab[];
  copiedTarget: string | null;
  onCopy: (target: string, text: string) => void;
}

const CodeBlock: React.FC<{ step: CliGuideStep; copied: boolean; onCopy: () => void }> = ({ step, copied, onCopy }) => (
  <div className="theme-fixed overflow-hidden rounded-xl bg-[#0b0b0d]">
    <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
      <span className="font-mono text-[11px] text-zinc-400">terminal</span>
      <button
        type="button"
        onClick={onCopy}
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
      >
        {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
    <pre tabIndex={0} className="max-h-[420px] overflow-auto px-4 py-4 font-mono text-[12px] leading-relaxed text-zinc-100">{step.code}</pre>
  </div>
);

/** Commands grouped in tabs; each tab has a short intro and one or more copyable blocks. */
export const CliGuideTabs: React.FC<CliGuideTabsProps> = ({ title, tabs, copiedTarget, onCopy }) => {
  const [activeId, setActiveId] = useState(tabs[0]?.id);
  const tab = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!tab) return null;
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white">
      <div className="px-5 pt-5 sm:px-6">
        <h2 className="text-[15px] font-semibold text-black">{title}</h2>
        <div role="tablist" className="mt-3 flex gap-5 overflow-x-auto border-b border-zinc-100">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === tab.id}
              onClick={() => setActiveId(t.id)}
              className={`-mb-px shrink-0 border-b-2 pb-2.5 text-[13px] font-medium transition-colors cursor-pointer ${
                t.id === tab.id ? 'border-black text-black' : 'border-transparent text-zinc-500 hover:text-black'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-6 px-5 pb-5 pt-4 sm:px-6" role="tabpanel">
        {tab.intro && <p className="text-[13px] text-zinc-600">{tab.intro}</p>}
        {tab.steps.map((step) => {
          const target = `guide-${tab.id}-${step.id}`;
          return (
            <div key={step.id} className="space-y-2">
              {step.title && <h3 className="text-[13px] font-semibold text-black">{step.title}</h3>}
              {step.description && <p className="text-[12px] leading-relaxed text-zinc-500">{step.description}</p>}
              <CodeBlock step={step} copied={copiedTarget === target} onCopy={() => onCopy(target, step.code)} />
            </div>
          );
        })}
      </div>
    </section>
  );
};
