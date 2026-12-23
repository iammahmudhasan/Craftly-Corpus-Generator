import React from 'react';
import { Ban, Check, CheckCheck, ChevronDown, Clock3, LockKeyhole } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { clock, closedText, nameColor, textParts } from '../chat.model';
import type { OutgoingMessage } from '../chat.types';
import { Attachments } from './Attachments';

/** One tick: sent. Two: somebody saw it. Two blue ones: everybody did. */
const Ticks: React.FC<{ seen: number; others: number }> = ({ seen, others }) => {
  const all = seen >= others && seen > 0;
  const label = seen === 0 ? 'Sent' : others <= 1 ? 'Seen' : `Seen by ${seen}`;
  const Icon = seen > 0 ? CheckCheck : Check;
  return (
    <span role="img" aria-label={label} title={label}>
      <Icon className={`h-4 w-4 ${all ? 'text-violet-400' : 'text-zinc-400'}`} aria-hidden="true" />
    </span>
  );
};

interface MessageBubbleProps {
  message: OutgoingMessage;
  own: boolean;
  /** The first of a run of one person. */
  first: boolean;
  /** In a group or a room the writer is named. */
  named: boolean;
  pending?: boolean;
  seen: number;
  others: number;
  onMenu: (at: DOMRect) => void;
  onRetry?: () => void;
  onDiscard?: () => void;
  onQuote?: () => void;
  onOpenMedia: (id: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({ message: m, own, first, named, pending, seen, others, onMenu, onRetry, onDiscard, onQuote, onOpenMedia }) => {
  const deleted = Boolean(m.deleted_at);
  const files = !deleted && !m.state ? (m.files ?? []) : [];
  const menu = !pending && !deleted && !m.state;
  return (
    <div id={`message-${m.id}`} className={`flex px-3 sm:px-[5%] ${first ? 'mt-2.5' : 'mt-0.5'} ${own ? 'justify-end' : 'justify-start'}`}>
      {named && !own && <span className="mr-2 w-8 shrink-0">{first && <UserAvatar name={m.sender_name} avatarUrl={m.sender_avatar_url} size="sm" />}</span>}
      <div className={`flex max-w-[82%] flex-col sm:max-w-[68%] ${own ? 'items-end' : 'items-start'}`}>
        <div className={`group relative min-w-20 rounded-2xl px-3 pb-2 pt-2 text-[14.5px] leading-[1.4] ${own ? 'rounded-br-[5px] bg-[#09090B] text-white' : 'rounded-bl-[5px] border border-zinc-200 bg-white text-zinc-900'}`}>
          {named && !own && first && (
            <p className="flex min-w-0 items-baseline gap-2 text-[13px]">
              <span className={`shrink-0 max-w-[60%] truncate font-semibold ${nameColor(m.sender_id)}`}>{m.sender_name}</span>
              <span className="truncate text-[12px] text-zinc-500">{m.sender_role_title}</span>
            </p>
          )}
          {m.reply_preview && (
            <button type="button" onClick={onQuote} className={`mb-1 block w-full cursor-pointer rounded-md border-l-[3px] border-violet-500 px-2.5 py-1.5 text-left text-[13px] ${own ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-100 text-zinc-700'}`}>
              <span className="line-clamp-2 break-words">{m.reply_preview}</span>
            </button>
          )}
          {files.length > 0 && <Attachments files={files} own={own} progress={pending && !m.failed ? (m.progress ?? 0) : null} caption={Boolean(m.body)} onStop={onDiscard} onOpenMedia={onOpenMedia} />}
          {deleted ? (
            <p className={`flex items-center gap-1.5 pr-14 italic ${own ? 'text-zinc-300' : 'text-zinc-600'}`}><Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{own ? 'You deleted this message' : 'This message was deleted'}</p>
          ) : m.state ? (
            <p className={`flex items-center gap-1.5 pr-14 italic ${own ? 'text-zinc-300' : 'text-zinc-600'}`}><LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{closedText(m.state)}</p>
          ) : files.length > 0 && !m.body ? null : (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {textParts(m.body).map((part, i) =>
                part.href ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{part.text}</a> : part.text
              )}
              {/* Room on the last line for the time, and on a touch screen for the options button beside it. */}
              <span className={`inline-block h-1 ${own ? 'w-[108px] [@media(hover:hover)]:w-[86px]' : 'w-[86px] [@media(hover:hover)]:w-16'}`} aria-hidden="true" />
            </p>
          )}
          <span className={`absolute bottom-1.5 ${menu ? 'right-7 [@media(hover:hover)]:right-2' : 'right-2'} flex items-center gap-1 text-[11px] tabular-nums ${own ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {m.bump_count > 0 && <span className="font-medium">Bump {m.bump_count}</span>}
            {clock(m.created_at)}
            {own && !deleted && (pending ? <Clock3 className="h-3 w-3" aria-label="Sending" /> : <Ticks seen={seen} others={others} />)}
          </span>
          {menu && (
            <button
              type="button"
              aria-label="Message options"
              aria-haspopup="menu"
              onClick={(e) => onMenu(e.currentTarget.getBoundingClientRect())}
              className={`absolute bottom-0 right-0 grid h-7 w-7 [@media(hover:hover)]:bottom-auto [@media(hover:hover)]:right-0.5 [@media(hover:hover)]:top-0.5 cursor-pointer place-items-center rounded-full ${own ? 'text-zinc-400' : 'text-zinc-500'} focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0 ${own ? '[@media(hover:hover)]:bg-[#09090B]' : '[@media(hover:hover)]:bg-white'}`}
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {m.failed && (
          <p role="alert" className="mt-1 flex flex-wrap items-center gap-x-3 rounded-lg bg-red-50 px-3 py-1.5 text-[13px] text-red-700">
            Not sent.
            <button type="button" onClick={onRetry} className="h-7 cursor-pointer font-semibold underline underline-offset-2">Try again</button>
            <button type="button" onClick={onDiscard} className="h-7 cursor-pointer underline underline-offset-2">Remove</button>
          </p>
        )}
      </div>
    </div>
  );
};
