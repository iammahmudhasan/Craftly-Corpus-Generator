import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { guidesFor, mcpAddress } from '../connect.constants';

/** How to connect, for each app, with the texts to copy. */
export const ConnectSteps: React.FC = () => {
  const guides = guidesFor(mcpAddress(window.location.origin));
  const [openId, setOpenId] = useState(guides[0].id);
  const [copied, setCopied] = useState<string | null>(null);
  const guide = guides.find((g) => g.id === openId) ?? guides[0];
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
    } catch {
      setCopied(null); // the text can be selected by hand
    }
  };

  return (
    <div>
      <div role="tablist" aria-label="Which app" className="flex gap-5 overflow-x-auto border-b border-zinc-100">
        {guides.map((g) => (
          <button
            key={g.id}
            id={`connect-tab-${g.id}`}
            type="button"
            role="tab"
            aria-selected={g.id === guide.id}
            aria-controls="connect-panel"
            onClick={() => setOpenId(g.id)}
            className={`-mb-px min-h-[40px] shrink-0 cursor-pointer border-b-2 text-[13px] font-medium transition-colors ${g.id === guide.id ? 'border-black text-black' : 'border-transparent text-zinc-500 hover:text-black'}`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div id="connect-panel" role="tabpanel" aria-labelledby={`connect-tab-${guide.id}`}>
        <ol className="mt-3.5 space-y-3">
          {guide.steps.map((step, i) => (
            <li key={step.text} className="flex gap-3 text-[13px] leading-relaxed text-zinc-700">
              <span className="w-4 shrink-0 font-semibold text-black">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p>{step.text}</p>
                {step.copy && (
                  <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-field py-1 pl-3 pr-1">
                    <code className="min-w-0 flex-1 break-words font-mono text-[12px] text-black">{step.copy}</code>
                    <button type="button" onClick={() => void copy(step.copy!)} aria-label={`Copy: ${step.copy}`} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12px] font-semibold text-black hover:bg-zinc-200">
                      {copied === step.copy ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                      {copied === step.copy ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        {guide.note && <p className="mt-3 text-xs leading-relaxed text-zinc-500">{guide.note}</p>}
      </div>
    </div>
  );
};
