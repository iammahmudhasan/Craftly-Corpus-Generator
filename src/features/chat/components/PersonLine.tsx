import React from 'react';
import { UserAvatar } from '../../../components/UserAvatar';
import type { ChatPerson } from '../chat.types';

/** A person in a list, with something at the right. */
export const PersonLine: React.FC<{ person: ChatPerson; you?: boolean; children?: React.ReactNode }> = ({ person, you, children }) => (
  <span className="flex items-center gap-3 px-5 py-2">
    <UserAvatar name={person.name} avatarUrl={person.avatar_url} size="md" />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[14.5px] font-semibold text-black">{you ? 'You' : person.name}</span>
      <span className="block truncate text-[13px] text-zinc-600">{person.title}</span>
    </span>
    {children}
  </span>
);
export const personOf = (people: ReadonlyArray<ChatPerson>, id: string): ChatPerson => people.find((p) => p.id === id) ?? { id, name: 'No longer here', title: '', avatar_url: null };
