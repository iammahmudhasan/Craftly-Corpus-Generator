import React from 'react';
import { Keyboard } from 'lucide-react';
import { SHORTCUT_HELP } from '../reviewShortcuts.model';

/** Toggle and list of the review keyboard shortcuts. */
export const ReviewShortcutHelp: React.FC<{ open: boolean; onToggle: () => void }> = ({ open, onToggle }) => (
  <div>
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="inline-flex items-center gap-1 text-[11.5px] text-zinc-500 hover:text-black cursor-pointer"
    >
      <Keyboard className="h-3.5 w-3.5" /> Shortcuts <kbd className="rounded border border-zinc-200 px-1 text-[10px]">?</kbd>
    </button>
    {open && (
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-zinc-50 px-3 py-2.5 text-[11.5px]">
        {SHORTCUT_HELP.map((s) => (
          <React.Fragment key={s.keys}>
            <dt className="whitespace-nowrap font-mono font-semibold text-black">{s.keys}</dt>
            <dd className="text-zinc-600">{s.action}</dd>
          </React.Fragment>
        ))}
      </dl>
    )}
  </div>
);
