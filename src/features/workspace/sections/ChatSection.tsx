import React from 'react';
import { ArrowUp, ChevronDown, ChevronUp, X } from 'lucide-react';
import {
  buildUnitMembersSummaryText,
  formatChatTimestamp,
} from '../../../lib/workspaceChat';
import { UserAvatar } from '../../../components/UserAvatar';
import type { WorkspaceSectionSharedProps } from '../workspaceFormats';
import { useChatSectionController } from '../chat.controller';

export interface ChatSectionProps extends WorkspaceSectionSharedProps {
  placeholder?: string;
  switchUpLabel?: string;
  switchDownLabel?: string;
  bumpRpcName?: string;
  seenRpcName?: string;
}

/** Hierarchical unit chat view with realtime sync, reply, and bump actions. */
export const ChatSection: React.FC<ChatSectionProps> = ({
  displayName,
  roleTitle,
  userId,
  isAdmin,
  profile,
  placeholder = 'Write a message',
  switchUpLabel = 'Switch up to superior unit',
  switchDownLabel = 'Switch down to your own unit',
  bumpRpcName = 'bump_unit_chat_message',
  seenRpcName = 'mark_unit_chat_seen',
}) => {
  const {
    units,
    activeUnit,
    canStepUp,
    canStepDown,
    messages,
    loadingThread,
    draft,
    setDraft,
    sending,
    replyingTo,
    setReplyingTo,
    bumpingId,
    errorNote,
    threadEndRef,
    composerInputRef,
    handleStepUnit,
    handleSend,
    handleBumpMessage,
  } = useChatSectionController({
    displayName,
    roleTitle,
    userId,
    isAdmin,
    profile,
    seenRpcName,
    bumpRpcName,
  });

  return (
    <div className="min-w-0 flex flex-col rounded-2xl border border-zinc-200 bg-white overflow-hidden h-[calc(100dvh-13.5rem)] min-h-[420px] lg:h-[calc(100vh-140px)] lg:min-h-[540px]">
      {/* Hierarchical Unit Header */}
      <div className="px-6 py-4 border-b border-zinc-200 bg-white flex items-start justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-base sm:text-[17px] font-bold tracking-tight text-black leading-snug">
            {activeUnit.title}
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500 leading-relaxed">{activeUnit.subtitle}</p>
          <p className="mt-1 text-xs text-zinc-600 leading-relaxed break-words">
            <strong className="font-semibold text-black">{activeUnit.members.length} people:</strong>{' '}
            {buildUnitMembersSummaryText(activeUnit.members)}
          </p>
        </div>

        {/* Up / Down Hierarchy Navigation Arrows */}
        <div className="flex items-center gap-1 shrink-0 pt-0.5">
          <button
            type="button"
            onClick={() => handleStepUnit('up')}
            disabled={!canStepUp}
            aria-label={switchUpLabel}
            title={canStepUp ? `Up to ${units[0]?.title}` : 'Already in superior unit'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
              canStepUp
                ? 'text-black hover:bg-zinc-100 cursor-pointer'
                : 'text-zinc-300 cursor-default'
            }`}
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleStepUnit('down')}
            disabled={!canStepDown}
            aria-label={switchDownLabel}
            title={canStepDown ? `Down to ${units[1]?.title}` : 'Already in your own unit'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
              canStepDown
                ? 'text-black hover:bg-zinc-100 cursor-pointer'
                : 'text-zinc-300 cursor-default'
            }`}
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Unit Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 bg-white">
        {loadingThread && messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-zinc-400">
            Loading {activeUnit.title} conversation...
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-semibold text-black">{activeUnit.title}</p>
            <p className="mt-1 text-xs text-zinc-500 max-w-sm">
              No messages in this unit yet. Send a message below to start the thread with{' '}
              {activeUnit.commanderName} and team members.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn =
              Boolean(userId && msg.sender_id === userId) || msg.sender_name === displayName;
            const seenOthersCount = (msg.seen_by ?? []).filter((id) => id !== msg.sender_id).length;
            const timeLabel = formatChatTimestamp(msg.created_at);

            if (isOwn) {
              return (
                <div key={msg.id} className="flex flex-col items-end">
                  <div className="max-w-[82%] sm:max-w-[66%] rounded-2xl bg-[#09090B] text-white px-4 py-3 text-[13px] leading-relaxed shadow-xs">
                    {msg.reply_preview && (
                      <div className="mb-2 border-l-2 border-zinc-500 pl-2.5 text-xs text-zinc-300 line-clamp-2">
                        {msg.reply_preview}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                  </div>
                  <div className="mt-1 flex items-center justify-end gap-2 text-[10px] text-zinc-400 tabular-nums">
                    <span>{timeLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingTo(msg);
                        composerInputRef.current?.focus();
                      }}
                      className="hover:text-black transition-colors cursor-pointer"
                    >
                      Reply
                    </button>
                    <button
                      type="button"
                      disabled={bumpingId === msg.id}
                      onClick={() => void handleBumpMessage(msg)}
                      className="hover:text-black transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Bump{msg.bump_count > 0 ? ` (${msg.bump_count})` : ''}
                    </button>
                    <span className={seenOthersCount > 0 ? 'text-zinc-600 font-medium' : ''}>
                      Seen{seenOthersCount > 0 ? ` (${seenOthersCount})` : ''}
                    </span>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex items-start gap-3">
                <UserAvatar
                  name={msg.sender_name}
                  avatarUrl={msg.sender_avatar_url}
                  size="sm"
                  className="mt-4 border-zinc-200 bg-zinc-200 text-zinc-800 shrink-0"
                />
                <div className="min-w-0 max-w-[82%] sm:max-w-[66%]">
                  <p className="text-[11px] text-zinc-500 mb-1 truncate">
                    {msg.sender_name}
                    {msg.sender_role_title ? ` · ${msg.sender_role_title}` : ''}
                  </p>
                  <div className="rounded-2xl bg-[#F4F4F5] text-zinc-900 px-4 py-2.5 text-[13px] leading-relaxed">
                    {msg.reply_preview && (
                      <div className="mb-2 border-l-2 border-zinc-400 pl-2.5 text-xs text-zinc-500 line-clamp-2">
                        {msg.reply_preview}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-zinc-400 tabular-nums">
                    <span>{timeLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingTo(msg);
                        composerInputRef.current?.focus();
                      }}
                      className="hover:text-black transition-colors cursor-pointer"
                    >
                      Reply
                    </button>
                    <button
                      type="button"
                      disabled={bumpingId === msg.id}
                      onClick={() => void handleBumpMessage(msg)}
                      className="hover:text-black transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Bump{msg.bump_count > 0 ? ` (${msg.bump_count})` : ''}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Bottom Message Composer Bar */}
      <div className="border-t border-zinc-200 px-5 py-3.5 bg-white shrink-0 space-y-2">
        {replyingTo && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#FAFAFA] border border-zinc-200 text-xs text-zinc-600">
            <span className="truncate">
              Replying to <strong className="text-black">{replyingTo.sender_name}</strong>:{' '}
              {replyingTo.body}
            </span>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              className="text-zinc-400 hover:text-black cursor-pointer shrink-0"
              aria-label="Cancel reply"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {errorNote && <p className="text-[11px] text-zinc-600">{errorNote}</p>}

        <form onSubmit={handleSend} className="flex items-center gap-3">
          <input
            ref={composerInputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            className="flex-1 min-w-0 h-11 rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 text-xs sm:text-sm text-black placeholder:text-zinc-400 focus:outline-none focus:border-black transition-colors"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            aria-label="Send message"
            className="w-10 h-10 rounded-full border border-zinc-200 bg-[#F7F7F7] hover:bg-[#09090B] hover:text-white hover:border-black text-zinc-600 flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:hover:bg-[#F7F7F7] disabled:hover:text-zinc-600"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
