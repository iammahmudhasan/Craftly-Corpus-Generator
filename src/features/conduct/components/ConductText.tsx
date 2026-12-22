import React, { useMemo } from 'react';
import { parseConductText } from '../conduct.model';

export const ConductText: React.FC<{ body: string }> = ({ body }) => {
  const blocks = useMemo(() => parseConductText(body), [body]);
  return (
    <div className="space-y-2 text-[14px] leading-relaxed text-zinc-700">
      {blocks.map((b, i) =>
        b.kind === 'heading' ? (
          <h3 key={i} className="pt-4 text-[15px] font-semibold text-black">{b.text}</h3>
        ) : b.kind === 'item' ? (
          <p key={i} className="flex gap-2.5">
            <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-zinc-500" aria-hidden="true" />
            <span className="min-w-0 break-words">{b.text}</span>
          </p>
        ) : (
          <p key={i} className="break-words">{b.text}</p>
        )
      )}
    </div>
  );
};
