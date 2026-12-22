import React, { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { SMALL_DARK } from '../../../components/formControls';
import { openChat } from '../chat.navigation';
import { startDirectChat } from '../chat.service';

/** Opens the private chat with somebody. Shown to those who may write first (`useCanStartChat`). */
export const MessageButton: React.FC<{ userId: string; name: string; compact?: boolean; onError: (message: string) => void }> = ({ userId, name, compact, onError }) => {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      openChat(await startDirectChat(userId));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return compact ? (
    <button type="button" disabled={busy} onClick={() => void open()} aria-label={`Message ${name}`} title={`Message ${name}`} className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-zinc-700 hover:bg-zinc-100 hover:text-black disabled:opacity-50">
      <MessageCircle className="h-5 w-5" aria-hidden="true" />
    </button>
  ) : (
    <button type="button" disabled={busy} onClick={() => void open()} className={SMALL_DARK}><MessageCircle className="h-4 w-4" aria-hidden="true" />{busy ? 'Opening…' : 'Message'}</button>
  );
};
