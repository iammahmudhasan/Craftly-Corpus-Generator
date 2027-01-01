import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { MANUAL_KEY_NOTE, MANUAL_SETUP_STEPS } from '../mfa.constants';
import { groupSecret, manualKey } from '../mfa.model';

/** For phones that cannot scan their own screen: the key, a Copy button and what to pick in the app. */
export const MfaManualKey: React.FC<{ secret: string }> = ({ secret }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(manualKey(secret));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mt-4 rounded-xl border border-zinc-500/75">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between min-h-[48px] px-4 py-3 text-left text-[15px] font-semibold text-black cursor-pointer"
      >
        Can't scan? Add the key by hand
        <span className="text-[14px] font-normal text-zinc-600">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="border-t border-zinc-200 px-4 pb-4 pt-3">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 select-all break-words rounded-lg bg-field px-3 py-2 font-sans text-[15px] font-semibold tracking-wide text-black">
              {groupSecret(manualKey(secret))}
            </code>
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-ink px-4 text-[14px] font-semibold text-white transition-colors hover:bg-zinc-800"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-2 text-[14px] text-zinc-600">{MANUAL_KEY_NOTE}</p>
          <ol className="mt-3 space-y-2.5">
            {MANUAL_SETUP_STEPS.map((step, i) => (
              <li key={step.title} className="flex gap-2.5 text-[14px]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-field text-[12px] font-semibold text-black">{i + 1}</span>
                <span>
                  <span className="font-semibold text-black">{step.title}</span>
                  <span className="block text-zinc-600">{step.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-[14px] text-zinc-600">The app now shows a 6-digit code that changes every 30 seconds. Enter it below.</p>
        </div>
      )}
    </div>
  );
};
