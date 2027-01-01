import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { openChat, openChatAt, useOpenChat } from '../chat.navigation';
import { useChatList } from '../chatList.controller';
import type { ChatSelf } from '../chatThread.controller';
import { setChatPrefs } from '../chat.service';
import { forgetRead, noteRead } from '../read';
import type { ChatPrefsChange } from '../chat.types';
import { ChatDialog } from './chatUi';
import { JoinGroup } from './JoinGroup';
import { KeysDialog } from './KeysDialog';
import { StarredMessages } from './StarredMessages';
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
  const [dialog, setDialog] = useState<'new' | 'info' | 'keys' | 'starred' | null>(null);
  const [, redraw] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const drafts = useRef(new Map<string, string>());
  const chat = list.chats.find((c) => c.key === openKey);
  const area = useVisibleArea(openKey !== null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const { reload } = list;

  // A chat somebody has just opened or been added to is not in the list yet.
  const missing = openKey !== null && !openKey.startsWith('join:') && !chat;
  useEffect(() => {
    if (missing) void reload();
  }, [missing, openKey, reload]);
  const go = (key: string) => {
    setDialog(null);
    openChat(key);
  };
  /** Opens a chat with a certain message in sight. */
  const goTo = (key: string, id: string) => {
    setDialog(null);
    openChatAt(key, id);
  };
  const setPrefs = (key: string, change: ChatPrefsChange) => {
    if (change.unread === false) return noteRead(key, null);
    if (change.unread) forgetRead(key);
    void setChatPrefs(key, change).then(() => setProblem(null), () => setProblem('That change was not saved. Check your connection and try again.')).then(reload);
  };
  const invite = openKey?.startsWith('join:') ? openKey.slice(5) : null;
  const note = problem ?? (list.loading
    ? 'Opening your chats…'
    : list.failed
      ? 'The chats could not be loaded. Check your connection.'
      : list.chats.length === 0
        ? list.canStart
          ? 'Start a private chat or a group with the button above.'
          : 'Your team’s room opens here when you get a position. Private messages from your leads arrive here too.'
        : null);

  return (
    <div className="-mx-4 -mt-2 lg:mx-0 lg:mt-0 lg:flex lg:h-[calc(100dvh-80px)] lg:min-h-[480px] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-zinc-200">
      <section aria-label="Chats" className={`flex min-w-0 flex-col bg-white lg:w-[340px] lg:shrink-0 lg:border-r lg:border-zinc-200 xl:w-[380px] ${openKey ? 'max-lg:invisible' : ''}`}>
        <ChatList chats={list.chats} openKey={openKey} userId={self.id} canStart={list.canStart} note={note} onOpen={go} onNew={() => setDialog('new')} onKeys={() => setDialog('keys')} onStarred={() => setDialog('starred')} onPrefs={setPrefs} />
      </section>
      <section aria-label="Open chat" style={area} className={`min-w-0 flex-1 flex-col bg-white max-lg:fixed max-lg:inset-0 max-lg:z-50 lg:flex ${openKey ? 'flex' : 'hidden'}`}>
        {invite ? (
          <JoinGroup key={invite} invite={invite} onClose={close} onOpened={(key) => void reload().then(() => go(key))} />
        ) : chat ? (
          <ChatThread
            key={chat.key}
            chat={chat}
            chats={list.chats}
            canStart={list.canStart}
            onOpenChat={go}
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
          <div className="flex h-full flex-1 flex-col items-center justify-center bg-paper px-8 text-center">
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
          onChanged={() => void reload()}
          onLeft={() => {
            setDialog(null);
            close();
          }}
          onOpenChat={go}
          onGo={goTo}
        />
      )}
      {dialog === 'starred' && (
        <ChatDialog title="Starred messages" onClose={closeDialog}>
          <StarredMessages chats={list.chats} unitKey={null} onGo={goTo} />
        </ChatDialog>
      )}
    </div>
  );
};
