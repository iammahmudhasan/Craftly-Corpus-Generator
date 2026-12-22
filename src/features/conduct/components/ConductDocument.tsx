import React from 'react';
import type { ConductBlock, ConductPart } from '../conduct.model';

const Blocks: React.FC<{ blocks: readonly ConductBlock[] }> = ({ blocks }) => (
  <div className="space-y-4 text-[16px] leading-[1.7] text-zinc-800 lg:text-[17px]">
    {blocks.map((b, i) =>
      b.kind === 'item' ? (
        <p key={i} className="relative break-words pl-6 before:absolute before:left-0 before:top-[0.82em] before:h-px before:w-3 before:bg-black">{b.text}</p>
      ) : (
        <p key={i} className="break-words">{b.text}</p>
      )
    )}
  </div>
);

/** The text set as a document: large titles, the number of each part in the margin. */
export const ConductDocument: React.FC<{ intro: readonly ConductBlock[]; parts: readonly ConductPart[] }> = ({ intro, parts }) => (
  <article aria-label="Text">
    {intro.length > 0 && <div className="pb-12 lg:pb-16"><Blocks blocks={intro} /></div>}
    {parts.map((p) => (
      <section key={p.id} id={p.id} tabIndex={-1} aria-labelledby={`${p.id}-title`} className="scroll-mt-14 border-t border-zinc-200 py-10 focus:outline-none lg:scroll-mt-0 lg:py-14">
        <h2 id={`${p.id}-title`} className="mb-6 flex items-baseline gap-4 text-[26px] font-bold leading-tight text-black lg:text-[32px]">
          {p.number && <span className="shrink-0 font-medium tabular-nums text-zinc-400">{p.number}</span>}
          <span className="min-w-0 break-words">{p.title}</span>
        </h2>
        <Blocks blocks={p.blocks} />
      </section>
    ))}
  </article>
);
