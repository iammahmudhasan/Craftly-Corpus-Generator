import React, { useEffect, useRef } from 'react';
import type { ConductPart } from '../conduct.model';
import { SIGN_ID } from '../conduct.reading';

interface ConductContentsProps {
  parts: readonly ConductPart[];
  active: string | null;
  onPick: (id: string) => void;
}

/** The list of parts, on black: beside the text on a laptop, in a sheet on a phone. */
export const ConductContents: React.FC<ConductContentsProps> = ({ parts, active, onPick }) => {
  const list = useRef<HTMLOListElement | null>(null);
  // On a low screen the list scrolls by itself, so the current part stays in view.
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <nav aria-label="Contents">
      <ol ref={list}>
        {[...parts, { id: SIGN_ID, number: null, title: 'Your signature' }].map((p) => {
          const here = p.id === active;
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-current={here ? 'true' : undefined}
                onClick={() => onPick(p.id)}
                className={`flex min-h-11 w-full cursor-pointer items-center gap-4 rounded-lg px-3 text-left text-[14px] leading-snug transition-colors lg:min-h-9 ${here ? 'bg-white font-semibold text-black' : 'text-zinc-400 hover:text-white'}`}
              >
                <span className="w-5 shrink-0 text-right tabular-nums">{p.number}</span>
                <span className="min-w-0 py-1.5">{p.title}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
