import React from 'react';
import { Check, Copy, X } from 'lucide-react';

interface ContributorNewKeyProps {
  token: string;
  copied: boolean;
  onCopy: () => void;
  onDismiss: () => void;
}

/** Shows a key right after it is created, so it can be copied into the terminal. */
export const ContributorNewKey: React.FC<ContributorNewKeyProps> = ({ token, copied, onCopy, onDismiss }) => (
  <div className="rounded-xl border border-zinc-900 bg-zinc-50 p-4">
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-[13px] font-semibold text-black">Your new key is ready</p>
        <p className="mt-0.5 text-[12px] text-zinc-500">Copy it into your terminal. Keep it private, like a password.</p>
      </div>
      <button type="button" onClick={onDismiss} className="text-zinc-400 hover:text-black cursor-pointer" aria-label="Close">
        <X className="h-4 w-4" />
      </button>
    </div>
    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
      <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-[12px] text-black">
        {token}
      </code>
      <button
        type="button"
        onClick={onCopy}
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-black px-4 text-[12px] font-semibold text-white hover:bg-zinc-800 transition-colors cursor-pointer"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? 'Copied' : 'Copy key'}
      </button>
    </div>
  </div>
);
