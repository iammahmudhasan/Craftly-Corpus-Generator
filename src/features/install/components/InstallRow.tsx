import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { canInstallHere, checkAgain, install, useInstallState } from '../install.service';

const WAIT_MS = 10_000;

/** In the profile on a phone: puts the workspace on the home screen. Not shown inside the installed app. */
export const InstallRow: React.FC = () => {
  const state = useInstallState();
  const [asked, setAsked] = useState<'no' | 'checking' | 'nothing'>('no');
  useEffect(() => {
    if (asked !== 'checking') return;
    if (state !== 'waiting') return setAsked('no');
    const timer = setTimeout(() => setAsked('nothing'), WAIT_MS);
    return () => clearTimeout(timer);
  }, [asked, state]);
  if (!canInstallHere()) return null;

  const detail =
    state === 'installed'
      ? 'Craftly is on its way to your home screen.'
      : state === 'ready'
        ? 'Put Craftly on your home screen.'
        : asked === 'checking'
          ? 'Asking Chrome…'
          : asked === 'nothing'
            ? 'Already installed? Open Craftly from your home screen. If not, check your internet and tap again.'
            : 'Tap to check whether Chrome is ready.';
  const press = () => {
    if (state === 'ready') return void install().catch(() => setAsked('nothing'));
    checkAgain();
    setAsked('checking');
  };
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <button type="button" onClick={press} disabled={state === 'installed' || asked === 'checking'} className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 active:bg-zinc-50 disabled:cursor-default">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700"><Download className="h-[18px] w-[18px]" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-black">Install app</span>
          <span className="block text-[12.5px] leading-snug text-zinc-500" aria-live="polite">{detail}</span>
        </span>
      </button>
    </div>
  );
};
