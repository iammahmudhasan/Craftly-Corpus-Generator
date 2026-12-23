import React from 'react';
import { richParts, type RichPart } from '../chat.text';
import type { MessageExtra } from '../crypto/extra';

const STYLE: Record<NonNullable<RichPart['style']>, string> = { bold: 'font-bold', italic: 'italic', strike: 'line-through', code: 'rounded bg-zinc-500/20 px-1 font-mono text-[0.9em]' };

/** The words of a message with links, names and simple styles. */
export const MessageText: React.FC<{ body: string; mentions?: MessageExtra['mentions']; own: boolean; userId: string }> = ({ body, mentions, own, userId }) => (
  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
    {richParts(body, mentions).map((part, i) => {
      if (part.href) return <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{part.text}</a>;
      if (part.mention) return <span key={i} className={`font-semibold ${own ? 'text-violet-300' : 'text-violet-700'} ${part.mention === userId ? 'rounded bg-violet-500/15 px-0.5' : ''}`}>{part.text}</span>;
      return part.style ? <span key={i} className={STYLE[part.style]}>{part.text}</span> : part.text;
    })}
  </p>
);
