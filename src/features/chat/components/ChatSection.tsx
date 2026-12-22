import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { openChat, useOpenChat } from '../chat.navigation';
import { useChatList } from '../chatList.controller';
import type { ChatSelf } from '../chatThread.controller';
import { KeysDialog } from './KeysDialog';
import { ChatInfo } from './ChatInfo';
import { ChatList } from './ChatList';
import { ChatThread } from './ChatThread';
import { NewChatDialog } from './NewChatDialog';

/** On a phone the open chat fills what the keyboard leaves of the screen. */
function useVisibleArea(on: boolean): React.CSSProperties | undefined {
  const [area, setArea] = useState<React.CSSProperties>();
  useEffect(() => {
    const view = window.visualViewport;
    const phone = window.matchMedia('(max-width: 1023px)');
    if (!on || !view) return setArea(undefined);
    const measure = () => setArea(phone.matches ? { height: view.height, top: view.offsetTop, bottom: 'auto' } : undefined);
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    phone.addEventListener('change', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
      phone.removeEventListener('change', measure);
    };
  }, [on]);
  return on ? area : undefined;
}

/** Chat: the list of rooms, private chats and groups, and the open one beside it (over it on a phone). */
export const ChatSection: React.FC<{ self: ChatSelf }> = ({ self }) => {
  const { openKey, close } = useOpenChat();
  const list = useChatList(self.id, openKey);
  const [dialog, setDialog] = useState<'new' | 'info' | 'keys' | null>(null);
  const [, redraw] = useState(0);
  const drafts = useRef(new Map<string, string>());
  const chat = list.chats.find((c) => c.key === openKey);
  const area = useVisibleArea(openKey !== null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const { reload } = list;

  // A chat somebody has just opened or been added to is not in the list yet.
  const missing = openKey !== null && !chat;
  useEffect(() => {
    if (missing) void reload();
  }, [missing, openKey, reload]);
  const go = (key: string) => {
    setDialog(null);
    openChat(key);
  };
  const note = list.loading
    ? 'Opening your chats…'
    : list.failed
      ? 'The chats could not be loaded. Check your connection.'
      : list.chats.length === 0
        ? list.canStart
          ? 'Start a private chat or a group with the button above.'
          : 'Your team’s room opens here when you get a position. Private messages from your leads arrive here too.'
        : null;

  return (
    <div className="-mx-4 -mt-2 lg:mx-0 lg:mt-0 lg:flex lg:h-[calc(100dvh-80px)] lg:min-h-[480px] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-zinc-200">
      <section aria-label="Chats" className={`flex min-w-0 flex-col bg-white lg:w-[340px] lg:shrink-0 lg:border-r lg:border-zinc-200 xl:w-[380px] ${openKey ? 'max-lg:invisible' : ''}`}>
        <ChatList chats={list.chats} openKey={openKey} userId={self.id} canStart={list.canStart} note={note} onOpen={go} onNew={() => setDialog('new')} onKeys={() => setDialog('keys')} />
      </section>
      <section aria-label="Open chat" style={area} className={`min-w-0 flex-1 flex-col bg-white max-lg:fixed max-lg:inset-0 max-lg:z-50 lg:flex ${openKey ? 'flex' : 'hidden'}`}>
        {chat ? (
          <ChatThread
            key={chat.key}
            chat={chat}
            self={self}
            draft={drafts.current.get(chat.key) ?? ''}
            onDraft={(text) => {
              drafts.current.set(chat.key, text);
              redraw((n) => n + 1);
            }}
            onClose={close}
            onInfo={() => setDialog('info')}
            onChanged={() => void reload()}
          />
        ) : (
          <div className="flex h-full flex-1 flex-col items-center justify-center bg-[#F0F2F5] px-8 text-center">
            <MessagesSquare className="h-8 w-8 text-zinc-500" aria-hidden="true" />
            <p className="mt-3 text-[15px] font-semibold text-black">{!openKey ? 'Choose a chat' : list.loading ? 'Opening the chat…' : 'This chat is not open to you'}</p>
            {openKey && !list.loading && <button type="button" onClick={close} className="mt-3 h-10 cursor-pointer rounded-lg border border-zinc-300 bg-white px-4 text-[13px] font-medium text-black hover:border-black">Back to the chats</button>}
          </div>
        )}
      </section>
      {dialog === 'keys' && <KeysDialog onClose={closeDialog} />}
      {dialog === 'new' && <NewChatDialog onClose={closeDialog} onOpened={go} />}
      {dialog === 'info' && chat && (
        <ChatInfo
          key={chat.key}
          chat={chat}
          userId={self.id}
          canStart={list.canStart}
          onClose={closeDialog}
          onChanged={reload}
          onLeft={() => {
            setDialog(null);
            close();
          }}
          onOpenChat={go}
        />
      )}
    </div>
  );
};
