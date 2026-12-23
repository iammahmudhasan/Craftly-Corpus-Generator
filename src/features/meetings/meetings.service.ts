import { supabase, supabaseAnonKey, supabaseUrl } from '../../lib/supabase';
import type { ChatPerson } from '../chat';
import type { HostAction, Kind, MeetBeat, MeetingCard, MeetingDoor, MeetingPlan, MeetState } from './meetings.types';

/** This page. Another tab or phone of the same person is another device. */
export const DEVICE = crypto.randomUUID();

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as T;
}

export const fetchMyMeetings = () => call<{ can_start: boolean; meetings: MeetingCard[] }>('my_meetings');
export const findMeeting = (code: string) => call<MeetingDoor>('find_meeting', { p_code: code });
export const fetchGuests = (id: string) => call<ChatPerson[]>('meeting_guests', { p_meeting: id });
export const saveMeeting = (id: string | null, plan: MeetingPlan, unitKey: string | null = null) =>
  call<MeetingCard>('save_meeting', { p_id: id, p_title: plan.title, p_starts_at: plan.starts_at, p_minutes: plan.minutes, p_repeats: plan.repeats, p_everyone: plan.everyone, p_lobby: plan.lobby, p_user_ids: plan.people.map((p) => p.id), p_unit_key: unitKey });

export const enterMeeting = (id: string, mic: boolean) => call<MeetState>('enter_meeting', { p_meeting: id, p_device: DEVICE, p_mic: mic });
export const readMeeting = (id: string) => call<MeetState>('meeting_state', { p_meeting: id, p_device: DEVICE });
export const beat = (id: string, after: number) => call<MeetBeat>('meeting_beat', { p_meeting: id, p_device: DEVICE, p_after: after });
export const leaveMeeting = (id: string) => call<null>('leave_meeting', { p_meeting: id, p_device: DEVICE });
export const setSelf = (id: string, change: { mic?: boolean; hand?: boolean; stop?: 'cam' | 'screen' }) =>
  call<null>('set_meeting_self', { p_meeting: id, p_device: DEVICE, p_mic: change.mic ?? null, p_hand: change.hand ?? null, p_stop: change.stop ?? null });
export const announceRecording = (id: string, on: boolean) => call<null>('record_meeting', { p_meeting: id, p_device: DEVICE, p_on: on });
export const putKey = (id: string, key: { id: string; after: string | null; proof: string; signature: string; parts: Record<string, { device: string; sealed: string }> }) =>
  call<boolean>('put_meeting_key', { p_meeting: id, p_device: DEVICE, p_id: key.id, p_after: key.after, p_proof: key.proof, p_signature: key.signature, p_parts: key.parts });
export const sendNote = (id: string, noteId: string, body: string, keep: boolean) => call<null>('say_in_meeting', { p_meeting: id, p_device: DEVICE, p_note_id: noteId, p_body: body, p_keep: keep });
export const asHost = (id: string, action: HostAction, user?: string) => call<null>('host_meeting', { p_meeting: id, p_action: action, p_user: user ?? null });

let token = '';
supabase.auth.onAuthStateChange((_event, session) => {
  token = session?.access_token ?? '';
});

/** The page is closing: this request outlives it. */
export function leaveOnClose(id: string): void {
  void fetch(`${supabaseUrl}/rest/v1/rpc/leave_meeting`, {
    method: 'POST',
    keepalive: true,
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_meeting: id, p_device: DEVICE }),
  }).catch(() => undefined);
}

/** The way to the media server goes through our own function, which holds its password. */
async function media<T>(id: string, action: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${supabaseUrl}/functions/v1/meetings?action=${action}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, meeting: id, device: DEVICE }),
    signal: AbortSignal.timeout(15_000),
  });
  const answer = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(answer.error ?? `The media server answered ${res.status}`), { status: res.status });
  return answer;
}

export interface PullAnswer {
  tracks: { device: string; kind: Kind; mid: string | null }[];
  offer?: string | null;
}
export const mediaOf = (id: string) => ({
  ice: () => media<{ servers: RTCIceServer[] }>(id, 'ice').then((a) => a.servers),
  publish: (kind: Kind, sdp: string, tracks: { mid: string; sound: boolean }[]) => media<{ sdp: string; v: number }>(id, 'publish', { kind, sdp, tracks }),
  receive: () => media<unknown>(id, 'receive'),
  pull: (tracks: { device: string; kind: Kind; rid: string }[]) => media<PullAnswer>(id, 'pull', { tracks }),
  answer: (sdp: string) => media<unknown>(id, 'answer', { sdp }),
  layers: (tracks: { mid: string; rid: string }[]) => media<unknown>(id, 'layers', { tracks }),
  drop: (mids: string[]) => media<unknown>(id, 'drop', { mids }),
});
export type Media = ReturnType<typeof mediaOf>;
