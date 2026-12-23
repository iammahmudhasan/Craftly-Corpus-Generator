import React from 'react';
import { Ban, Check, CheckCheck, ChevronDown, Clock3, LockKeyhole } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { clock, closedText, nameColor, textParts } from '../chat.model';
import type { OutgoingMessage } from '../chat.types';
import { useLongPress } from '../longPress';
import { Attachments } from './Attachments';

/** One tick: sent. Two: somebody saw it. Two violet ones: everybody did. */
const Ticks: React.FC<{ seen: number; others: number }> = ({ seen, others }) => {
  const all = seen >= others && seen > 0;
  const label = seen === 0 ? 'Sent' : others <= 1 ? 'Seen' : `Seen by ${seen}`;
  const Icon = seen > 0 ? CheckCheck : Check;
  return (
    <span role="img" aria-label={label} title={label} className="animate-[chatFade_200ms_ease-out] motion-reduce:animate-none">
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
  const voiceOnly = files.length === 1 && files[0].kind === 'voice' && !m.body;
  const menu = !pending && !deleted && !m.state;
  const hold = useLongPress(menu ? onMenu : null);
  return (
    <div id={`message-${m.id}`} data-own={own} className={`flex px-3 sm:px-[5%] ${first ? 'mt-2.5' : 'mt-[3px]'} ${own ? 'justify-end' : 'justify-start'}`}>
      {named && !own && <span className="mr-2 w-8 shrink-0">{first && <UserAvatar name={m.sender_name} avatarUrl={m.sender_avatar_url} size="sm" />}</span>}
      <div className={`flex max-w-[82%] flex-col sm:max-w-[68%] ${own ? 'items-end' : 'items-start'}`}>
        <div {...hold} className={`group relative min-w-20 rounded-[14px] px-3.5 pb-2 pt-2.5 text-[16px] leading-[1.45] [-webkit-touch-callout:none] sm:text-[15px] [@media(hover:none)]:select-none ${own ? 'theme-fixed rounded-br-[4px] bg-ink text-white dark:bg-[#2d2d33]' : 'rounded-bl-[4px] border border-zinc-200 bg-white text-zinc-900'}`}>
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
          {files.length > 0 && <Attachments files={files} own={own} from={{ name: m.sender_name, avatar: m.sender_avatar_url }} progress={pending && !m.failed ? (m.progress ?? 0) : null} caption={Boolean(m.body)} onStop={onDiscard} onOpenMedia={onOpenMedia} />}
          {deleted ? (
            <p className={`flex items-center gap-1.5 italic ${own ? 'text-zinc-300' : 'text-zinc-600'}`}><Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{own ? 'You deleted this message' : 'This message was deleted'}</p>
          ) : m.state ? (
            <p className={`flex items-center gap-1.5 italic ${own ? 'text-zinc-300' : 'text-zinc-600'}`}><LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{closedText(m.state)}</p>
          ) : files.length > 0 && !m.body ? null : (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {textParts(m.body).map((part, i) =>
                part.href ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{part.text}</a> : part.text
              )}
            </p>
          )}
          <span className={`flex items-center justify-end gap-1 text-[11.5px] leading-4 tabular-nums ${voiceOnly ? 'pointer-events-none relative -mt-5' : 'mt-0.5'} ${own ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {m.bump_count > 0 && <span className="font-medium">Bump {m.bump_count}</span>}
            {clock(m.created_at)}
            {own && !deleted && !m.failed && (pending ? <Clock3 className="h-4 w-4 p-0.5" aria-label="Sending" /> : <Ticks seen={seen} others={others} />)}
          </span>
          {menu && (
            <button
              type="button"
              aria-label="Message options"
              aria-haspopup="menu"
              onClick={(e) => onMenu(e.currentTarget.getBoundingClientRect())}
              className={`absolute right-0.5 top-0.5 grid h-7 w-7 cursor-pointer place-items-center rounded-full opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:sr-only ${own ? 'bg-ink text-zinc-400 dark:bg-[#2d2d33]' : 'bg-white text-zinc-500'}`}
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
