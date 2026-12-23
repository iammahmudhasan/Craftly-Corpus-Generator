import React from 'react';
import { Moon } from 'lucide-react';
import { setDark, useDark } from '../lib/theme';

export const ThemeSwitch: React.FC = () => {
  const dark = useDark();
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <button type="button" role="switch" aria-checked={dark} onClick={() => setDark(!dark)} className="flex w-full cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-zinc-50 active:bg-zinc-50">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700"><Moon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
        <span className="flex-1 text-[14px] font-semibold text-black">Dark mode</span>
        <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${dark ? 'bg-ink' : 'bg-zinc-300'}`} aria-hidden="true">
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-[left] duration-200 motion-reduce:transition-none ${dark ? 'left-6' : 'left-1'}`} />
        </span>
      </button>
    </div>
  );
};
