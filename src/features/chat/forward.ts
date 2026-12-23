import { insertUnitChatMessage } from './chat.service';
import type { ShownMessage } from './chat.types';
import type { ChatSelf } from './chatThread.controller';
import { lockText } from './crypto/keyring';
import { withKey } from './crypto/withKey';
import { openedFile } from './files/fileStore';
import { sendFiles, type ReadyFile } from './files/prepare';

export const FORWARD_AT_ONCE = 5;

/** Locks a message again for each chosen chat. Its files get new keys, so the first chat's keys open nothing there. */
export async function forwardMessage(message: ShownMessage, keys: string[], self: ChatSelf): Promise<void> {
  const files: ReadyFile[] = [];
  for (const note of message.files ?? []) files.push({ note, blob: await openedFile(note) });
  // A name called here means nobody in another chat.
  const extra = { ...message.extra, mentions: undefined, forwarded: true };
  for (const key of keys) {
    const id = crypto.randomUUID();
    const notes = files.length ? await sendFiles(key, files, () => undefined, new AbortController().signal) : [];
    const now = new Date().toISOString();
    await withKey(async (fresh) =>
      insertUnitChatMessage(
        {
          id,
          unit_key: key,
          unit_title: '',
          sender_id: self.id,
          sender_name: self.name,
          sender_avatar_url: self.avatarUrl,
          sender_role_title: self.title,
          body: await lockText(key, id, message.body, null, notes, fresh, extra),
          reply_to_id: null,
          reply_preview: null,
          bump_count: 0,
          bumped_by: [],
          bumped_at: null,
          created_at: now,
          updated_at: now,
        },
        notes.map((n) => n.id)
      )
    );
  }
}

