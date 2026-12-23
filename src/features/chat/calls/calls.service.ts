import { supabase, supabaseAnonKey, supabaseUrl } from '../../../lib/supabase';
import type { CallState, CallView } from './calls.types';

/** This page. Another tab or phone of the same person is another device. */
export const DEVICE = crypto.randomUUID();

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as T;
}

export const startCall = (unitKey: string, video: boolean) => call<CallView>('start_call', { p_unit_key: unitKey, p_video: video, p_device: DEVICE });
export const joinCall = (id: string) => call<CallView>('join_call', { p_call: id, p_device: DEVICE });
export const readCall = (id: string, after: number) => call<CallState>('call_state', { p_call: id, p_device: DEVICE, p_after: after });
export const sendNote = (id: string, to: string, noteId: string, body: string) => call<null>('send_call_note', { p_call: id, p_device: DEVICE, p_to_device: to, p_note_id: noteId, p_body: body });
export const leaveCall = (id: string) => call<null>('leave_call', { p_call: id, p_device: DEVICE });
export const declineCall = (id: string) => call<null>('leave_call', { p_call: id });
export const reportCall = (id: string, ms: number, path: 'direct' | 'relay' | 'none') => call<null>('report_call', { p_call: id, p_device: DEVICE, p_ms: Math.round(ms), p_path: path });
export const fetchMyCalls = () => call<CallView[]>('my_calls');

let token = '';
supabase.auth.onAuthStateChange((_event, session) => {
  token = session?.access_token ?? '';
});

/** The page is closing: this request outlives it. */
export function leaveOnClose(id: string): void {
  void fetch(`${supabaseUrl}/rest/v1/rpc/leave_call`, {
    method: 'POST',
    keepalive: true,
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_call: id, p_device: DEVICE }),
  }).catch(() => undefined);
}

const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

/** Where the two sides can find each other. Without an answer in time the call goes on without the relay. */
export async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/chat-calls?action=ice`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5_000) });
    const answer = (await res.json()) as { servers?: RTCIceServer[] };
    return res.ok && answer.servers?.length ? answer.servers : STUN;
  } catch {
    return STUN;
  }
}
