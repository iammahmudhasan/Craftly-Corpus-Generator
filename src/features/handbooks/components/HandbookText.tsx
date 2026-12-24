import React from 'react';
import type { Block, Inline } from '../handbooks.types';

const InlineText: React.FC<{ parts: Inline[] }> = ({ parts }) => (
  <>
    {parts.map((p, i) => {
      if (p.kind === 'bold') return <strong key={i} className="font-semibold text-black">{p.text}</strong>;
      if (p.kind === 'code') return <code key={i} className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[0.92em]">{p.text}</code>;
      if (p.kind === 'link') return <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="font-medium text-black underline underline-offset-4 [overflow-wrap:anywhere]">{p.text}</a>;
      return <React.Fragment key={i}>{p.text}</React.Fragment>;
    })}
  </>
);

/** One part of a book. Built from parsed blocks, never from HTML. */
export const HandbookText: React.FC<{ blocks: Block[] }> = ({ blocks }) => (
  <div className="space-y-4 text-[14px] leading-relaxed text-zinc-800">
    {blocks.map((b, i) => {
      if (b.kind === 'heading') {
        return b.level === 3
          ? <h4 key={i} className="pt-2 text-[14px] font-semibold text-black">{b.text}</h4>
          : <h3 key={i} className="pt-4 text-[17px] font-bold tracking-tight text-black">{b.text}</h3>;
      }
      if (b.kind === 'para') return <p key={i}><InlineText parts={b.parts} /></p>;
      if (b.kind === 'quote') return <p key={i} className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[13px] text-zinc-700"><InlineText parts={b.parts} /></p>;
      if (b.kind === 'list') {
        const Tag = b.ordered ? 'ol' : 'ul';
        return (
          <Tag key={i} className={`space-y-1.5 pl-5 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
            {b.items.map((item, j) => <li key={j}><InlineText parts={item} /></li>)}
          </Tag>
        );
      }
      const [head, ...rows] = b.rows;
      return (
        <div key={i} className="handbook-table overflow-x-auto rounded-xl border border-zinc-200">
          <table className={`w-full border-collapse ${head.length > 2 ? 'min-w-[520px]' : ''} text-left text-[13px]`}>
            <thead className="bg-zinc-50">
              <tr>{head.map((c, j) => <th key={j} scope="col" className="border-b border-zinc-200 px-3 py-2 font-semibold text-black"><InlineText parts={c} /></th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, j) => (
                <tr key={j} className="align-top">
                  {r.map((c, k) => <td key={k} className="break-words border-b border-zinc-100 px-3 py-2"><InlineText parts={c} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    })}
  </div>
);
