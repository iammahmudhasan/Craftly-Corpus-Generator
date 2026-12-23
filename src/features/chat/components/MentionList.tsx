import React from 'react';
import { UserAvatar } from '../../../components/UserAvatar';
import type { ChatPerson } from '../chat.types';

/** Who fits what is typed after an @. */
export const MentionList: React.FC<{ people: ChatPerson[]; chosen: number; onPick: (person: ChatPerson) => void }> = ({ people, chosen, onPick }) => (
  <ul role="listbox" aria-label="Call somebody by name" className="mb-2 overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1">
    {people.map((p, i) => (
      <li key={p.id} role="option" aria-selected={i === chosen}>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(p)} className={`flex h-11 w-full cursor-pointer items-center gap-3 px-3 text-left hover:bg-zinc-100 ${i === chosen ? 'bg-zinc-100' : ''}`}>
          <UserAvatar name={p.name} avatarUrl={p.avatar_url} size="sm" />
          <span className="truncate text-[14px] font-semibold text-black">{p.name}</span>
          <span className="truncate text-[13px] text-zinc-600">{p.title}</span>
        </button>
      </li>
    ))}
  </ul>
);
