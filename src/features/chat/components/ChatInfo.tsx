import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, Pencil, UserPlus } from 'lucide-react';
import { FIELD, PRIMARY, SMALL_DARK } from '../../../components/formControls';
import { UserAvatar } from '../../../components/UserAvatar';
import { chatIdOf } from '../chat.model';
import { addChatPeople, fetchChatMembers, removeChatPerson, renameChatGroup, setChatAdmin, startDirectChat } from '../chat.service';
import type { ChatEntry, ChatPerson, GroupPerson } from '../chat.types';
import { ChatAvatar, ChatDialog } from './chatUi';
import { toggled } from './NewChatDialog';
import { PeoplePicker } from './PeoplePicker';

const ACTION = 'flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left text-[14.5px] font-medium hover:bg-zinc-50 disabled:opacity-50';
const SMALL = 'h-9 cursor-pointer rounded-lg border border-zinc-300 px-3 text-[13px] font-medium hover:border-black disabled:opacity-50';

interface ChatInfoProps {
  chat: ChatEntry;
  userId: string;
  canStart: boolean;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  onLeft: () => void;
  onOpenChat: (key: string) => void;
}

/** Who is in the chat. A group's admins change it here, and anybody leaves it here. */
export const ChatInfo: React.FC<ChatInfoProps> = ({ chat, userId, canStart, onClose, onChanged, onLeft, onOpenChat }) => {
  const group = chat.kind === 'group';
  const id = chatIdOf(chat.key);
  const [people, setPeople] = useState<GroupPerson[] | null>(() =>
    chat.kind === 'room' ? chat.members.map((m) => ({ id: m.id, name: m.name, title: m.roleLabel, avatar_url: m.avatar_url ?? null, admin: false })) : null
  );
  const [adding, setAdding] = useState<ChatPerson[] | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (group) setPeople(await fetchChatMembers(id));
  }, [group, id]);
  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [load]);

  const run = async (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await onChanged();
      if (after) after();
      else await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const admin = group && (people ? people.some((p) => p.id === userId && p.admin) : chat.admin);

  if (adding) {
    return (
      <ChatDialog title={`Add to ${chat.name}`} onClose={() => setAdding(null)}>
        {error && <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}
        <PeoplePicker picked={adding} hidden={new Set(people?.map((p) => p.id))} onTap={(p) => setAdding((list) => toggled(list ?? [], p))} />
        <div className="shrink-0 space-y-2 border-t border-zinc-100 p-4">
          <p className="text-center text-[12.5px] text-zinc-600">New people can also read the earlier messages.</p>
          <button type="button" disabled={busy || !adding.length} onClick={() => void run(async () => { await addChatPeople(id, adding.map((p) => p.id)); await load(); }, () => setAdding(null))} className={PRIMARY}>
            {adding.length ? `Add ${adding.length === 1 ? adding[0].name : `${adding.length} people`}` : 'Choose people'}
          </button>
        </div>
      </ChatDialog>
    );
  }

  return (
    <ChatDialog title={group ? 'Group info' : chat.kind === 'room' ? 'Room info' : 'Contact info'} onClose={onClose}>
      <div className="min-h-0 overflow-y-auto overscroll-contain pb-4">
        <div className="flex flex-col items-center gap-1 px-5 pb-5 pt-2 text-center">
          <ChatAvatar chat={chat} large />
          {naming === null ? (
            <h3 className="mt-3 flex items-center gap-1 text-[19px] font-bold text-black">
              {chat.name}
              {admin && <button type="button" onClick={() => setNaming(chat.name)} aria-label="Change the name" className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-zinc-600 hover:bg-zinc-100 hover:text-black"><Pencil className="h-4 w-4" /></button>}
            </h3>
          ) : (
            <form className="mt-3 flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => renameChatGroup(id, naming), () => setNaming(null)); }}>
              <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={60} aria-label="Group name" className={`${FIELD} h-10`} />
              <button type="submit" disabled={busy || !naming.trim()} className={SMALL_DARK}>Save</button>
            </form>
          )}
          <p className="text-[13px] leading-relaxed text-zinc-600">{group ? `Group, ${people?.length ?? chat.people} people` : chat.title}</p>
          {chat.kind === 'direct' && <p className="mt-3 max-w-[300px] text-[13px] leading-relaxed text-zinc-600">Only the two of you can open this chat in the workspace. No CEO or admin sees it here.</p>}
        </div>
        {error && <p role="alert" className="mx-5 mb-3 rounded-xl bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</p>}

        {chat.kind !== 'direct' && (
          <>
            {admin && (
              <button type="button" onClick={() => setAdding([])} className={`${ACTION} text-black`}>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-700 text-white"><UserPlus className="h-5 w-5" aria-hidden="true" /></span>Add people
              </button>
            )}
            {!people && !error && <p className="px-5 py-3 text-[13px] text-zinc-600">Loading…</p>}
            <ul>
              {people?.map((p) => {
                const actions = p.id !== userId && (admin || canStart);
                const line = (
                  <>
                    <UserAvatar name={p.name} avatarUrl={p.avatar_url} size="md" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-semibold text-black">{p.id === userId ? 'You' : p.name}</span>
                      <span className="block truncate text-[13px] text-zinc-600">{p.title}</span>
                    </span>
                    {p.admin && <span className="shrink-0 rounded-md bg-green-100 px-2 py-0.5 text-[12px] font-medium text-green-900">Admin</span>}
                  </>
                );
                return (
                  <li key={p.id}>
                    {actions ? <button type="button" aria-expanded={chosen === p.id} onClick={() => setChosen(chosen === p.id ? null : p.id)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-2.5 text-left hover:bg-zinc-50">{line}</button> : <div className="flex items-center gap-3 px-5 py-2.5">{line}</div>}
                    {actions && chosen === p.id && (
                      <div className="flex flex-wrap gap-2 px-5 pb-3 pl-[72px]">
                        {canStart && <button type="button" disabled={busy} className={`${SMALL} text-black`} onClick={() => void run(async () => onOpenChat(await startDirectChat(p.id)), () => undefined)}>Message</button>}
                        {admin && <button type="button" disabled={busy} className={`${SMALL} text-black`} onClick={() => void run(() => setChatAdmin(id, p.id, !p.admin))}>{p.admin ? 'Take admin away' : 'Make admin'}</button>}
                        {admin && <button type="button" disabled={busy} className={`${SMALL} text-red-700`} onClick={() => void run(() => removeChatPerson(id, p.id))}>Remove</button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {chat.people > (people?.length ?? chat.people) && <p className="px-5 py-2 text-[13px] text-zinc-600">and {chat.people - (people?.length ?? 0)} more</p>}
            {group && (
              <div className="mt-2 border-t border-zinc-100 pt-2">
                {leaving ? (
                  <div className="space-y-3 px-5 py-2">
                    <p className="text-[13px] text-zinc-700">You will no longer see this group or its messages. An admin can add you again.</p>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void run(() => removeChatPerson(id, userId), onLeft)} className={`${SMALL} text-red-700`}>Leave the group</button>
                      <button type="button" onClick={() => setLeaving(false)} className={`${SMALL} text-black`}>Stay</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setLeaving(true)} className={`${ACTION} text-red-700`}><LogOut className="mx-2.5 h-5 w-5" aria-hidden="true" />Leave group</button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </ChatDialog>
  );
};
