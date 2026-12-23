import { useEffect, useMemo, useState } from 'react';
import { chatIdOf } from './chat.model';
import { fetchChatMembers } from './chat.service';
import type { ChatEntry, ChatPerson } from './chat.types';
import type { ChatSelf } from './chatThread.controller';

/** Who is in the open chat, for names under reactions and votes and after an @. */
export function useChatPeople(chat: ChatEntry, self: ChatSelf): ChatPerson[] {
  const [group, setGroup] = useState<ChatPerson[]>([]);
  useEffect(() => {
    if (chat.kind !== 'group') return;
    let live = true;
    fetchChatMembers(chatIdOf(chat.key)).then((people) => live && setGroup(people), () => undefined);
    return () => {
      live = false;
    };
  }, [chat.key, chat.kind, chat.people]);
  return useMemo(() => {
    if (chat.kind === 'group') return group;
    const me = { id: self.id, name: self.name, title: self.title, avatar_url: self.avatarUrl };
    if (chat.kind === 'direct') return [me, ...(chat.other_id ? [{ id: chat.other_id, name: chat.name, title: chat.title ?? '', avatar_url: chat.avatar_url }] : [])];
    return chat.members.map((m) => ({ id: m.id, name: m.name, title: m.roleLabel, avatar_url: m.avatar_url ?? null }));
  }, [chat, group, self.id, self.name, self.title, self.avatarUrl]);
}
