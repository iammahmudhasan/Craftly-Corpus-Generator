import { supabase } from '../../../lib/supabase';

export interface MyIdentity {
  id: string;
  public_keys: string;
  backup: string | null;
}

export interface SealedEpoch {
  id: string;
  seq: number;
  made_by: string;
  proof: string;
  signature: string;
  created_at: string;
  sealed: string;
}

export interface Keyring {
  /** The caller's identity now; another one when they started over on another device. */
  me: string | null;
  last: { id: string; made_by: string; created_at: string } | null;
  people: { user_id: string; identity: string }[];
  /** The identities that have the last key. */
  holders: string[];
  /** Keys locked for the caller that they did not name in `have`. */
  epochs: SealedEpoch[];
}

export interface SealedFor {
  identity: string;
  sealed: string;
}

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as T;
}

export const fetchMyIdentity = () => call<MyIdentity | null>('my_chat_identity');
export const registerIdentity = (id: string, publicKeys: string, replaces: string | null) => call<null>('register_chat_identity', { p_id: id, p_public_keys: publicKeys, p_replaces: replaces });
export const saveBackup = (identity: string, sealed: string) => call<null>('save_chat_backup', { p_identity: identity, p_sealed: sealed });
export const fetchPublicKeys = (ids: string[]) => call<{ id: string; user_id: string; public_keys: string }[]>('chat_public_keys', { p_ids: ids });
export const fetchKeyring = (unitKey: string, have: string[]) => call<Keyring>('chat_keyring', { p_unit_key: unitKey, p_have: have });
export const startEpoch = (unitKey: string, id: string, after: string | null, proof: string, signature: string, keys: SealedFor[]) =>
  call<boolean>('start_chat_epoch', { p_unit_key: unitKey, p_id: id, p_after: after, p_proof: proof, p_signature: signature, p_keys: keys });
export const giveEpochKeys = (epoch: string, keys: SealedFor[]) => call<number>('give_chat_epoch_keys', { p_epoch: epoch, p_keys: keys });
export const fetchKeysWanted = () => call<{ unit_key: string; epoch: string; created_at: string; identity: string }[]>('chat_keys_wanted');
