import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { RECOVERY_CODES_FILE } from '../mfa.constants';
import { recoveryCodesFile } from '../mfa.model';

/** The ten new codes with Download and Copy; they cannot be shown again. */
export const RecoveryCodesList: React.FC<{ codes: string[]; email: string | null; dark?: boolean }> = ({ codes, email, dark = false }) => {
  const [copied, setCopied] = useState(false);
  const text = recoveryCodesFile(codes, email);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${RECOVERY_CODES_FILE}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const button = `inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border text-[13px] font-medium transition-colors ${dark ? 'border-zinc-800 bg-zinc-950 text-white hover:bg-zinc-900' : 'border-zinc-200 bg-white text-black hover:border-black'}`;
  return (
    <div>
      <ul className={`grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border p-4 text-center font-mono text-[13px] ${dark ? 'border-zinc-800 bg-zinc-950 text-white' : 'border-zinc-200 bg-[#FAFAFA] text-black'}`}>
        {codes.map((code) => <li key={code} className="whitespace-nowrap">{code}</li>)}
      </ul>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={download} className={button}><Download className="h-4 w-4" />Download</button>
        <button type="button" onClick={() => void copy()} className={button}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
};
