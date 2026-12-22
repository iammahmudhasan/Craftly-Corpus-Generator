import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import type { ChatUnitRow, UnitChatMessage } from '../../lib/workspaceChat';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';

const CHAT_SELECT_FIELDS =
  'id, unit_key, unit_title, sender_id, sender_name, sender_avatar_url, sender_role_title, body, reply_to_id, reply_preview, bump_count, bumped_by, bumped_at, created_at, updated_at';

/** The caller's units, top first, with their members. */
export async function fetchMyChatUnits(): Promise<ChatUnitRow[]> {
  const { data, error } = await supabase.rpc('my_chat_units');
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as ChatUnitRow[]) : [];
}

/** The latest 200 messages of a unit, oldest first. */
export async function fetchUnitChatMessages(
  unitKey: string
): Promise<UnitChatMessage[] | null> {
  const { data, error } = await supabase
    .from('unit_chat_messages')
    .select(CHAT_SELECT_FIELDS)
    .eq('unit_key', unitKey)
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
export function markUnitChatSeen(unitKey: string, rpcName: string): void {
  // A Supabase call is sent only when it is awaited or given a handler.
  supabase.rpc(rpcName, { target_unit_key: unitKey }).then(undefined, () => undefined);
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

/** Persist a new message to Supabase when configured, else return optimistic record. */
export async function insertUnitChatMessage(params: {
  optimistic: UnitChatMessage;
  userId?: string | null;
}): Promise<UnitChatMessage> {
  if (!isSupabaseConfigured || !params.userId) return params.optimistic;
  const { data, error } = await supabase
    .from('unit_chat_messages')
    .insert({
      id: params.optimistic.id,
      unit_key: params.optimistic.unit_key,
      unit_title: params.optimistic.unit_title,
      sender_id: params.userId,
      sender_name: params.optimistic.sender_name,
      sender_avatar_url: params.optimistic.sender_avatar_url,
      sender_role_title: params.optimistic.sender_role_title,
      body: params.optimistic.body,
      reply_to_id: params.optimistic.reply_to_id,
      reply_preview: params.optimistic.reply_preview,
    })
    .select(CHAT_SELECT_FIELDS)
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to send message.');
  }
  return (data as unknown as UnitChatMessage) ?? params.optimistic;
}

/** Call bump RPC on Supabase when configured and online. */
export async function bumpUnitChatMessageRpc(
  messageId: string,
  rpcName: string
): Promise<UnitChatMessage | null> {
  const { data, error } = await supabase.rpc(rpcName, {
    target_message_id: messageId,
  });
  if (error || !data) return null;
  return data as UnitChatMessage;
}
