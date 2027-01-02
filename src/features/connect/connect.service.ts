import { supabase } from '../../lib/supabase';
import { toConnectedApp, toOffer } from './connect.model';
import type { AppScope, ConnectedApp, ConnectOffer, ConnectQuery } from './connect.types';

const asked = (q: ConnectQuery) => ({ p_client: q.client, p_redirect: q.redirect, p_scope: q.scope, p_challenge: q.challenge, p_method: q.method });

export async function fetchOffer(q: ConnectQuery): Promise<ConnectOffer> {
  const { data, error } = await supabase.rpc('connect_request', asked(q));
  if (error) throw new Error(error.message);
  return toOffer(data as Record<string, unknown>);
}

/** The code the app turns into its own access. Needs a fresh second step; `supabase` asks for it. */
export async function connectApp(q: ConnectQuery, scopes: AppScope[]): Promise<string> {
  const { data, error } = await supabase.rpc('connect_app', { ...asked(q), p_scopes: scopes, p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function fetchConnectedApps(): Promise<ConnectedApp[]> {
  const { data, error } = await supabase.rpc('my_connected_apps');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(toConnectedApp);
}

export async function disconnectApp(id: string): Promise<void> {
  const { error } = await supabase.rpc('disconnect_app', { p_id: id });
  if (error) throw new Error(error.message);
}
