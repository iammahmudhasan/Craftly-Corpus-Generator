import { deviceId } from '../../lib/device';
import { decodeJwtPayload } from '../../lib/sessionClock';
import { supabase } from '../../lib/supabase';
import { toDevice } from './devices.model';
import type { SignedInDevice } from './devices.types';

export async function fetchMyDevices(): Promise<SignedInDevice[]> {
  const { data, error } = await supabase.rpc('my_devices');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(toDevice);
}

/** One of the other devices, or all of them. Never this one. */
export async function signOutDevices(id: string | null): Promise<void> {
  const { error } = await supabase.rpc('sign_out_devices', { p_session: id });
  if (error) throw new Error(error.message);
}

const SAID_KEY = 'craftly.device.session';

/** Tells the server once per sign-in which device this is. A device the account never used is told to the member. */
export async function sayDevice(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const session = decodeJwtPayload(data.session?.access_token)?.session_id;
  const device = deviceId();
  if (typeof session !== 'string' || !device || window.localStorage.getItem(SAID_KEY) === session) return;
  const { error } = await supabase.rpc('device_seen', { p_device: device });
  if (!error) window.localStorage.setItem(SAID_KEY, session);
}
