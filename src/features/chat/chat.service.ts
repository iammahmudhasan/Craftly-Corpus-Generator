import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import type { ChatUnitRow, UnitChatMessage } from '../../lib/workspaceChat';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';
import type { ChatListAnswer, ChatPerson, GroupPerson } from './chat.types';

const CHAT_SELECT_FIELDS =
  'id, unit_key, unit_title, sender_id, sender_name, sender_avatar_url, sender_role_title, body, reply_to_id, reply_preview, bump_count, bumped_by, bumped_at, created_at, updated_at, is_event, deleted_at';

/** The caller's units, top first, with their members. */
export async function fetchMyChatUnits(): Promise<ChatUnitRow[]> {
  const { data, error } = await supabase.rpc('my_chat_units');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as ChatUnitRow[]) : [];
}

/** The latest 200 messages of a chat, or the 200 before a time, oldest first. */
export async function fetchUnitChatMessages(unitKey: string, before?: string): Promise<UnitChatMessage[] | null> {
  let query = supabase.from('unit_chat_messages').select(CHAT_SELECT_FIELDS).eq('unit_key', unitKey);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(200);

  if (error || !Array.isArray(data)) return null;
  return (data as unknown as UnitChatMessage[]).reverse();
}

/** Whether a message changed, and how many people saw the caller's last ones. */
export async function fetchUnitChatState(unitKey: string): Promise<{ marker: string; seen: Record<string, number> } | null> {
  const { data, error } = await supabase.rpc('unit_chat_state', { p_unit_key: unitKey });
  if (error || !data) return null;
  return data as { marker: string; seen: Record<string, number> };
}

/** Mark incoming messages in a unit thread as seen by the current user. */
export async function markUnitChatSeen(unitKey: string): Promise<void> {
  await supabase.rpc('mark_unit_chat_seen', { target_unit_key: unitKey });
}

/** Subscribe to Supabase Realtime events scoped to one unit key. */
export function subscribeUnitChatRealtime(params: {
  unitKey: string;
  onDelta: (
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRow: UnitChatMessage | null,
    oldRow: { id?: string | null } | null
  ) => void;
  /** False while the live connection is down or was refused. */
  onLive: (live: boolean) => void;
}): () => void {
  const channel = supabase
    .channel(uniqueRealtimeChannelName(`unit_chat_${params.unitKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`))
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'unit_chat_messages',
        filter: `unit_key=eq.${params.unitKey}`,
      },
      (payload) => {
        params.onDelta(
          payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE',
          (payload.new ?? null) as UnitChatMessage | null,
          (payload.old ?? null) as { id?: string | null } | null
        );
      }
    )
    .subscribe((status) => params.onLive(status === 'SUBSCRIBED'));

  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Saves a message. Sent again with the same id after a lost answer, it is not written twice. */
export async function insertUnitChatMessage(message: UnitChatMessage, files: string[] = []): Promise<UnitChatMessage> {
  if (!isSupabaseConfigured) return message;
  // The text and what it answers travel locked in the body (crypto/keyring.ts).
  const { data, error } = await supabase
    .from('unit_chat_messages')
    .insert({
      id: message.id,
      unit_key: message.unit_key,
      unit_title: message.unit_title,
      sender_id: message.sender_id,
      sender_name: message.sender_name,
      sender_avatar_url: message.sender_avatar_url,
      sender_role_title: message.sender_role_title,
      body: message.body,
      ...(files.length ? { files } : {}),
    })
    .select(CHAT_SELECT_FIELDS)
    .single();
  if (error?.code === '23505') {
    const { data: saved } = await supabase.from('unit_chat_messages').select(CHAT_SELECT_FIELDS).eq('id', message.id).single();
    if (saved) return saved as unknown as UnitChatMessage;
  }
  if (error) throw Object.assign(new Error(error.message || 'The message was not sent.'), { code: error.code });
  return data as unknown as UnitChatMessage;
}

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const bumpUnitChatMessage = (id: string) => call<UnitChatMessage>('bump_unit_chat_message', { target_message_id: id });
export const deleteChatMessage = (id: string) => call<UnitChatMessage>('delete_chat_message', { p_message_id: id });

export const fetchChatList = () => call<ChatListAnswer>('my_chat_list');
export const fetchUnreadChatCount = () => call<number>('my_unread_chat_count');
export const fetchCanStartChat = () => call<boolean>('can_start_chat');
export const findChatPeople = (search: string) => call<ChatPerson[]>('chat_find_people', { p_search: search });

/** The key of the private chat with a person, new or not. */
export const startDirectChat = (userId: string) => call<string>('start_direct_chat', { p_user_id: userId });
export const createChatGroup = (name: string, userIds: string[]) => call<string>('create_chat_group', { p_name: name, p_user_ids: userIds });
export const fetchChatMembers = (chatId: string) => call<GroupPerson[]>('chat_members', { p_chat_id: chatId });
export const addChatPeople = (chatId: string, userIds: string[]) => call<number>('add_chat_people', { p_chat_id: chatId, p_user_ids: userIds });
export const removeChatPerson = (chatId: string, userId: string) => call<null>('remove_chat_person', { p_chat_id: chatId, p_user_id: userId });
export const setChatAdmin = (chatId: string, userId: string, admin: boolean) => call<null>('set_chat_admin', { p_chat_id: chatId, p_user_id: userId, p_admin: admin });
export const renameChatGroup = (chatId: string, name: string) => call<null>('rename_chat_group', { p_chat_id: chatId, p_name: name });

let callsLeaving: Promise<unknown> = Promise.resolve();

/** The person's own private topic (policy "Listen to own calls"). A message on it only says: look again. */
export function subscribeCalls(userId: string, onNudge: (payload: Record<string, unknown>) => void): () => void {
  let channel: ReturnType<typeof supabase.channel> | null = null;
  let stopped = false;
  // The same topic cannot be joined while the page is still leaving it.
  void callsLeaving.then(() => {
    if (stopped) return;
    channel = supabase.channel(`calls:${userId}`, { config: { private: true } }).on('broadcast', { event: 'call' }, (message) => onNudge((message.payload ?? {}) as Record<string, unknown>)).subscribe();
  });
  return () => {
    stopped = true;
    if (channel) callsLeaving = supabase.removeChannel(channel).catch(() => undefined);
  };
}
