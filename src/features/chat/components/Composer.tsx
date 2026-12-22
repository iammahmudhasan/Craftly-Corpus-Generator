import React, { useLayoutEffect, useRef } from 'react';
import { SendHorizontal, X } from 'lucide-react';
import type { UnitChatMessage } from '../../../lib/workspaceChat';

interface ComposerProps {
  draft: string;
  onDraft: (text: string) => void;
  replyTo: UnitChatMessage | null;
  onCancelReply: () => void;
  onSend: (text: string) => void;
}

/** Enter sends on a computer and starts a new line on a phone. */
export const Composer: React.FC<ComposerProps> = ({ draft, onDraft, replyTo, onCancelReply, onSend }) => {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [draft]);
  useLayoutEffect(() => {
    if (replyTo) field.current?.focus();
  }, [replyTo]);
  const text = draft.trim();
  const send = () => {
    if (!text) return;
    onSend(text);
    field.current?.focus();
  };
  return (
    <form
      className="shrink-0 bg-[#F0F2F5] px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 lg:pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {replyTo && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-green-700 bg-white py-1.5 pl-3 pr-1 text-[13px]">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-green-800">{replyTo.sender_name}</span>
            <span className="block truncate text-zinc-600">{replyTo.body}</span>
          </span>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100"><X className="h-4 w-4" /></button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={field}
          rows={1}
          value={draft}
          maxLength={4000}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
            e.preventDefault();
            send();
          }}
          placeholder="Write a message"
          aria-label="Write a message"
          className="min-h-11 min-w-0 flex-1 resize-none rounded-3xl bg-white px-4 py-2.5 text-base leading-6 text-black placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-400 sm:text-[15px]"
        />
        <button type="submit" disabled={!text} aria-label="Send message" onMouseDown={(e) => e.preventDefault()} className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full bg-green-700 text-white hover:bg-green-800 disabled:cursor-default disabled:bg-zinc-300">
          <SendHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
};
