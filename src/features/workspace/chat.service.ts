import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import type { ChatTeamProfileRow, UnitChatMessage } from '../../lib/workspaceChat';
import type { DepartmentId } from '../../types/database';
import { uniqueRealtimeChannelName } from '../../lib/realtimeChannel';

const CHAT_SELECT_FIELDS =
  'id, unit_key, unit_title, sender_id, sender_name, sender_avatar_url, sender_role_title, body, reply_to_id, reply_preview, bump_count, bumped_by, seen_by, bumped_at, created_at, updated_at';

/** Load full team roster for CEOs/admins or department roster for members. */
export async function fetchChatTeamRoster(params: {
  isCeo: boolean;
  isAdmin: boolean;
  assignedDepartment: DepartmentId;
}): Promise<ChatTeamProfileRow[] | null> {
  if (params.isCeo || params.isAdmin) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, avatar_url, role, department, position_title, is_ceo, reports_to')
      .order('created_at', { ascending: true })
      .limit(200);
    if (!error && Array.isArray(data)) {
      return data as ChatTeamProfileRow[];
    }
  }
  const { data: rpcData, error: rpcErr } = await supabase.rpc('get_department_members', {
    target_department: params.assignedDepartment,
  });
  if (!rpcErr && Array.isArray(rpcData)) {
    return rpcData as ChatTeamProfileRow[];
  }
  return null;
}

/** Load chronological messages for a hierarchical chat unit. */
export async function fetchUnitChatMessages(
  unitKey: string
): Promise<UnitChatMessage[] | null> {
  const { data, error } = await supabase
    .from('unit_chat_messages')
    .select(CHAT_SELECT_FIELDS)
    .eq('unit_key', unitKey)
    .order('created_at', { ascending: true })
    .limit(200);

  if (error || !Array.isArray(data)) return null;
  return data as UnitChatMessage[];
}

/** Mark incoming messages in a unit thread as seen by the current user. */
export function markUnitChatSeen(unitKey: string, rpcName: string): void {
  void supabase.rpc(rpcName, { target_unit_key: unitKey });
}

/** Subscribe to Supabase Realtime events scoped to one unit key. */
export function subscribeUnitChatRealtime(params: {
  unitKey: string;
  onDelta: (
    eventType: 'INSERT' | 'UPDATE' | 'DELETE',
    newRow: UnitChatMessage | null,
    oldRow: { id?: string | null } | null
  ) => void;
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
    .subscribe();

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
      seen_by: [params.userId],
    })
    .select(CHAT_SELECT_FIELDS)
    .single();

  if (error) {
    throw new Error(error.message || 'Failed to send message.');
  }
  return (data as UnitChatMessage) ?? params.optimistic;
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
