import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Users } from 'lucide-react';
import type { ChatUnitMember } from '../../../lib/workspaceChat';
import { UserAvatar } from '../../../components/UserAvatar';

const STACK = 4;

/**
 * Who is in the unit: a compact "N people" button with a few faces. Pressing it opens
 * a scrollable list of every member (name and role); pressing again folds it back up,
 * so long units never push the conversation down.
 */
export const ChatUnitMembers: React.FC<{
  unitKey: string;
  members: ReadonlyArray<ChatUnitMember>;
  count: number;
  commanderName: string;
}> = ({ unitKey, members, count, commanderName }) => {
  const [open, setOpen] = useState(false);
  const panelId = `chat-unit-members-${unitKey}`;

  // A different unit starts folded.
  useEffect(() => setOpen(false), [unitKey]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const shown = members.slice(0, STACK);
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className={`inline-flex max-w-full items-center gap-2.5 rounded-full border py-1 pl-1 pr-3 text-[12.5px] font-semibold transition-colors cursor-pointer ${
          open ? 'border-black bg-black text-white' : 'border-zinc-200 bg-zinc-50 text-black hover:border-zinc-400'
        }`}
      >
        <span className="flex -space-x-2">
          {shown.map((m) => (
            <UserAvatar key={m.id} name={m.name} avatarUrl={m.avatar_url} size="xs" className="ring-2 ring-white" />
          ))}
        </span>
        <span className="whitespace-nowrap">{count} people</span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
      </button>

      {open && (
        <div
          id={panelId}
          className="mt-2 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-3.5 py-2 text-[11.5px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" /> Led by <strong className="font-semibold text-black">{commanderName}</strong>
            </span>
            <span className="tabular-nums">{count}</span>
          </div>
          <ul className="max-h-[min(18rem,40vh)] overflow-y-auto overscroll-contain py-1">
            {members.map((m) => {
              const role = m.roleLabel && m.roleLabel.trim().toLowerCase() !== m.name.trim().toLowerCase() ? m.roleLabel : '';
              return (
                <li key={m.id} className="flex items-center gap-3 px-3.5 py-2 hover:bg-zinc-50">
                  <UserAvatar name={m.name} avatarUrl={m.avatar_url} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold text-black">
                      {m.name}
                      {m.isCurrentUser && <span className="ml-1.5 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600">You</span>}
                    </p>
                    {role && <p className="truncate text-[12px] text-zinc-500">{role}</p>}
                  </div>
                </li>
              );
            })}
            {count > members.length && <li className="px-3.5 py-2 text-[12px] text-zinc-600">and {count - members.length} more</li>}
          </ul>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-center gap-1 border-t border-zinc-100 py-2 text-[12px] font-semibold text-zinc-600 hover:bg-zinc-50 hover:text-black cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" /> Hide list
          </button>
        </div>
      )}
    </div>
  );
};
