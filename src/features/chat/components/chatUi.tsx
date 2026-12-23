import React, { useEffect } from 'react';
import { Search, Users, X } from 'lucide-react';
import { UserAvatar } from '../../../components/UserAvatar';
import { useGroupPhoto } from '../about.controller';
import type { ChatEntry } from '../chat.types';

/** A person's picture, or the sign of a room or a group. */
export const ChatAvatar: React.FC<{ chat: Pick<ChatEntry, 'key' | 'kind' | 'name' | 'avatar_url' | 'photo'>; large?: boolean; small?: boolean }> = ({ chat, large, small }) => {
  const photo = useGroupPhoto(chat);
  if (chat.kind === 'direct') return <UserAvatar name={chat.name} avatarUrl={chat.avatar_url} size={large ? 'xl' : small ? 'md' : 'lg'} />;
  const size = large ? 'h-20 w-20' : small ? 'h-10 w-10' : 'h-12 w-12';
  if (photo) return <img src={photo} alt="" className={`shrink-0 rounded-full object-cover ${size}`} />;
  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${size} ${chat.kind === 'room' ? 'bg-ink text-white' : 'border border-zinc-300 bg-white text-black'}`} aria-hidden="true">
      <Users className={large ? 'h-9 w-9' : 'h-5 w-5'} strokeWidth={1.9} />
    </span>
  );
};

/** A dialog from the bottom on a phone, in the middle from there on. Escape and a tap outside close it. */
export const ChatDialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-shade/50 sm:items-center sm:p-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[92dvh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] sm:max-h-[min(92dvh,720px)] sm:rounded-2xl">
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-4">
          <h2 className="min-w-0 truncate text-[17px] font-bold text-black">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100 hover:text-black"><X className="h-5 w-5" /></button>
        </header>
        {children}
      </div>
    </div>
  );
};

export const SearchField: React.FC<{ value: string; onChange: (value: string) => void; label: string }> = ({ value, onChange, label }) => (
  <div className="relative">
    <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
    <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} className="h-11 w-full rounded-full bg-zinc-100 pl-11 pr-4 text-base text-black placeholder:text-zinc-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black sm:text-sm" />
  </div>
);
