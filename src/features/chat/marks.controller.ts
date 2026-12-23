import { useCallback, useRef, useState } from 'react';
import { fetchChatMarks, setChatMark } from './chat.service';
import type { ChatMark } from './chat.types';
import { writeMark, type MarkValue } from './crypto/extra';
import { markRow } from './chat.model';
import { closedRows, lockText, openFirst } from './crypto/keyring';
import { withKey } from './crypto/withKey';

const same = (a: ChatMark, b: ChatMark) => a.message_id === b.message_id && a.user_id === b.user_id && a.kind === b.kind;

/** Reactions, changed texts and votes of the open chat. */
export function useMarks(chatKey: string, userId: string) {
  const [marks, setMarks] = useState<ChatMark[]>([]);
  const turn = useRef(0);

  const show = useCallback((mark: ChatMark) => {
    setMarks((all) => {
      const before = all.find((m) => same(m, mark));
      if (before && mark.updated_at && before.updated_at > mark.updated_at) return all;
      return [...all.filter((m) => m !== before), mark];
    });
  }, []);

  const apply = useCallback((mark: ChatMark) => {
    turn.current++;
    const row = mark.body ? [markRow(mark)] : [];
    if (closedRows(row).length) void openFirst(row).then(() => show(mark));
    else show(mark);
  }, [show]);

  /** Those of the messages from a time on, which replace the ones shown. */
  const load = useCallback(async (from: string) => {
    for (let tries = 0; tries < 4; tries++) {
      const mine = ++turn.current;
      const rows = await fetchChatMarks(chatKey, from).catch(() => null);
      if (!rows) return;
      await openFirst(rows.filter((m) => m.body).map(markRow));
      // Something came live in between, newer than this answer: ask again.
      if (mine === turn.current) return setMarks(rows);
    }
  }, [chatKey]);

  /** Without a value the mark is taken back. */
  const put = useCallback(
    async (message: { id: string; created_at: string }, kind: ChatMark['kind'], value: MarkValue | null) => {
      const note = crypto.randomUUID();
      await withKey(async (fresh) => {
        const body = value ? await lockText(chatKey, note, writeMark(message.id, value), null, [], fresh) : null;
        const saving = setChatMark(message.id, kind, note, body);
        // Shown at once; the answer of the server puts its own time on it.
        if (kind !== 'edit') apply({ message_id: message.id, user_id: userId, kind, unit_key: chatKey, message_at: message.created_at, note_id: note, body, updated_at: '' });
        apply(await saving);
      });
    },
    [chatKey, userId, apply]
  );
  return { marks, load, apply, put };
}
