import React, { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { mcpAddress } from '../connect.constants';
import { guidesFor } from '../connect.guides';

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
      <div role="group" aria-label="Which app" className="flex flex-wrap gap-2">
        {guides.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={g.id === guide.id}
            onClick={() => setOpenId(g.id)}
            className={`min-h-[36px] cursor-pointer rounded-lg border px-3 text-[13px] font-medium transition-colors ${g.id === guide.id ? 'border-ink bg-ink text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-black hover:text-black'}`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div>
        <ol className="mt-3.5 space-y-3">
          {guide.steps.map((step, i) => (
            <li key={step.text} className="flex gap-3 text-[13px] leading-relaxed text-zinc-700">
              <span className="w-4 shrink-0 font-semibold text-black">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p>{step.text}</p>
                {step.copy && (
                  <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-field py-1 pl-3 pr-1">
                    <code className="min-w-0 flex-1 whitespace-pre-wrap break-words py-1.5 font-mono text-[12px] leading-relaxed text-black">{step.copy}</code>
                    <button type="button" onClick={() => void copy(step.copy!)} aria-label={`Copy: ${step.copy}`} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12px] font-semibold text-black hover:bg-zinc-200">
                      {copied === step.copy ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                      {copied === step.copy ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
                {step.open && (
                  <a href={step.open.href} className="mt-1.5 inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink bg-ink px-3 text-[12px] font-semibold text-white hover:bg-zinc-800">
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />{step.open.label}
                  </a>
                )}
              </div>
            </li>
          ))}
        </ol>
        {guide.note && <p className="mt-3 text-xs leading-relaxed text-zinc-500 [overflow-wrap:anywhere]">{guide.note}</p>}
      </div>
    </div>
  );
};
