import { useCallback, useSyncExternalStore } from 'react';
import { chatHash, chatKeyFromHash } from './chat.model';

/** The open chat is part of the address, so Back closes it and a notification can open it. */
let openedFromList = false;

export function openChat(key: string): void {
  if (chatKeyFromHash(window.location.hash) !== null) {
    window.location.replace(chatHash(key));
    return;
  }
  openedFromList = window.location.hash === '#chat';
  window.location.hash = chatHash(key).slice(1);
}

/** A message to go to, taken once by its chat, also when that chat has still to open. */
let goal: { key: string; id: string } | null = null;
const GOAL = 'craftly-chat-goal';
export function openChatAt(key: string, id: string): void {
  goal = { key, id };
  openChat(key);
  window.dispatchEvent(new Event(GOAL));
}
export function onGoal(key: string, go: (id: string) => void): () => void {
  const take = () => {
    if (goal?.key !== key) return;
    go(goal.id);
    goal = null;
  };
  take();
  window.addEventListener(GOAL, take);
  return () => window.removeEventListener(GOAL, take);
}

function closeChat(): void {
  if (openedFromList) window.history.back();
  else window.location.replace('#chat');
  openedFromList = false;
}

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
};

export function useOpenChat(): { openKey: string | null; close: () => void } {
  const openKey = useSyncExternalStore(subscribe, () => chatKeyFromHash(window.location.hash));
  return { openKey, close: useCallback(closeChat, []) };
}
