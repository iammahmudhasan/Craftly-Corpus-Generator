import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import type { ChatUnitRow, UnitChatMessage } from '../../lib/workspaceChat';
import { joinRoom } from '../../lib/live';
import type { Catalog, CatalogItem, ChatListAnswer, ChatMark, ChatOption, ChatPerson, ChatPrefsChange, ChatState, GroupPerson } from './chat.types';

const CHAT_SELECT_FIELDS =
  'id, unit_key, unit_title, sender_id, sender_name, sender_avatar_url, sender_role_title, body, reply_to_id, reply_preview, bump_count, bumped_by, bumped_at, created_at, updated_at, is_event, deleted_at, deleted_by, expires_at';

/** The caller's units, top first, with their members. */
export async function fetchMyChatUnits(): Promise<ChatUnitRow[]> {
  const { data, error } = await supabase.rpc('my_chat_units');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as ChatUnitRow[]) : [];
}

/** Each message carries a signature of some kilobytes, so a page of them is not longer than what a phone shows in a few swipes. */
export const CHAT_PAGE = 80;

/** The latest messages of a chat, or those before a time, oldest first. */
export async function fetchUnitChatMessages(unitKey: string, before?: string): Promise<UnitChatMessage[] | null> {
  let query = supabase.from('unit_chat_messages').select(CHAT_SELECT_FIELDS).eq('unit_key', unitKey);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(CHAT_PAGE);

  if (error || !Array.isArray(data)) return null;
  return (data as unknown as UnitChatMessage[]).reverse();
}

/** The latest messages, oldest first, when this device has some already: only what is new or changed is fetched. */
export async function fetchLatestMessages(unitKey: string, have: ReadonlyArray<UnitChatMessage>): Promise<UnitChatMessage[] | null> {
  const known = new Map(have.filter((m) => m.updated_at).map((m) => [m.id, m]));
  if (!known.size) return fetchUnitChatMessages(unitKey);
  const since = [...known.values()].reduce((max, m) => (m.updated_at > max ? m.updated_at : max), '');
  const latest = (fields: string) => supabase.from('unit_chat_messages').select(fields).eq('unit_key', unitKey);
  const [list, changed] = await Promise.all([
    latest('id, updated_at').order('created_at', { ascending: false }).limit(CHAT_PAGE),
    latest(CHAT_SELECT_FIELDS).gt('updated_at', since).order('created_at', { ascending: false }).limit(CHAT_PAGE),
  ]);
  if (list.error || changed.error) return null;
  const wanted = list.data as unknown as { id: string; updated_at: string }[];
  for (const row of changed.data as unknown as UnitChatMessage[]) known.set(row.id, row);
  const missing = wanted.filter((w) => known.get(w.id)?.updated_at !== w.updated_at).map((w) => w.id);
  if (missing.length > CHAT_PAGE / 2) return fetchUnitChatMessages(unitKey);
  if (missing.length) for (const row of await fetchMessagesById(missing)) known.set(row.id, row);
  return wanted.flatMap((w) => known.get(w.id) ?? []).reverse();
}

/** Whether a message changed, and how many people saw the caller's last ones. */
export async function fetchUnitChatState(unitKey: string): Promise<ChatState | null> {
  const { data, error } = await supabase.rpc('unit_chat_state', { p_unit_key: unitKey });
  if (error || !data) return null;
  return data as ChatState;
}

/** Everything in a chat up to a time is read; without a time, everything there is. Throws when the server has not heard it. */
export const markUnitChatSeen = (unitKey: string, until: string | null) => call<number>('mark_unit_chat_seen', { target_unit_key: unitKey, p_until: until });

/** What happens in a chat while it is open: messages, marks on them, and that pins or ticks changed. */
export function subscribeRoom(params: {
  unitKey: string;
  onRow: (row: UnitChatMessage, isNew: boolean) => void;
  onGone: (ids: string[]) => void;
  onMark: (mark: ChatMark) => void;
  onState: () => void;
  /** False while the live connection is down or was refused. */
  onLive: (live: boolean) => void;
}): () => void {
  return joinRoom(params.unitKey, {
    message: ({ op, row, ids }) => (op === 'DELETE' ? params.onGone(Array.isArray(ids) ? (ids as string[]) : []) : row ? params.onRow(row as UnitChatMessage, op === 'INSERT') : undefined),
    mark: ({ mark }) => mark && params.onMark(mark as ChatMark),
    state: params.onState,
    live: params.onLive,
  });
}

/** Saves a message. Sent again with the same id after a lost answer, it is not written twice. */
export async function insertUnitChatMessage(message: UnitChatMessage, files: string[] = [], mentions: string[] = []): Promise<UnitChatMessage> {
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
      ...(mentions.length ? { mentions } : {}),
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
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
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
export const setChatOption = (chatId: string, option: ChatOption, value: number) => call<null>('set_chat_option', { p_chat_id: chatId, p_option: option, p_value: value });
export const chatInvite = (chatId: string, act: 'get' | 'new' | 'off') => call<string | null>('chat_invite', { p_chat_id: chatId, p_do: act });
export const openChatInvite = (invite: string, join: boolean) => call<{ name: string; people: number; key: string | null }>('open_chat_invite', { p_invite: invite, p_join: join });

export type AboutKind = 'text' | 'photo';
export type AboutRow = { note: string; by: string; body: string };
export const fetchChatAbout = (chatId: string) => call<Partial<Record<AboutKind, AboutRow>>>('chat_about', { p_chat_id: chatId });
export const setChatAbout = (chatId: string, kind: AboutKind, note: string, body: string | null) => call<null>('set_chat_about', { p_chat_id: chatId, p_kind: kind, p_note: note, p_body: body });

export const fetchChatMarks = (unitKey: string, from: string) => call<ChatMark[]>('chat_marks_since', { p_unit_key: unitKey, p_from: from });
export const setChatMark = (messageId: string, kind: ChatMark['kind'], note: string, body: string | null) => call<ChatMark>('set_chat_mark', { p_message: messageId, p_kind: kind, p_note: note, p_body: body });
export const pinChatMessage = (messageId: string, days: number) => call<null>('pin_chat_message', { p_message: messageId, p_days: days });
export const setChatOwn = (messageId: string, change: { starred?: boolean; hidden?: boolean }) => call<null>('set_chat_own', { p_message: messageId, p_starred: change.starred ?? null, p_hidden: change.hidden ?? null });
export const fetchStarred = (unitKey: string | null) => call<(UnitChatMessage & { edit: ChatMark | null })[]>('my_starred_messages', { p_unit_key: unitKey });
export const fetchMessageInfo = (messageId: string) => call<(ChatPerson & { seen: boolean })[]>('chat_message_info', { p_message: messageId });
export const setChatPrefs = (unitKey: string, change: ChatPrefsChange) => call<null>('set_chat_prefs', { p_unit_key: unitKey, p_change: change });
export const sayTyping = (unitKey: string) => call<null>('chat_typing', { p_unit_key: unitKey });

/** Some messages by their id, such as pinned ones from long ago. */
export async function fetchMessagesById(ids: string[]): Promise<UnitChatMessage[]> {
  const { data, error } = await supabase.from('unit_chat_messages').select(CHAT_SELECT_FIELDS).in('id', ids);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as UnitChatMessage[];
}

export const fetchCatalog = () => call<Catalog>('chat_catalog');
export const saveCatalogItem = (item: CatalogItem | Omit<CatalogItem, 'id'>, remove = false) =>
  call<Catalog>('save_catalog_item', { p_id: 'id' in item ? item.id : null, p_name: item.name, p_about: item.about, p_price: item.price, p_link: item.link, p_remove: remove });
