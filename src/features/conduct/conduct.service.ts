import { supabase } from '../../lib/supabase';
import type { ConductStatus, ConductSubmission, MemberSignature } from './conduct.types';

const BUCKET = 'member-identity';

export async function fetchMyConduct(withText = false): Promise<ConductStatus> {
  const { data, error } = await supabase.rpc('my_conduct', { p_with_text: withText });
  if (error) throw new Error(error.message);
  return data as ConductStatus;
}

export async function signConduct(s: ConductSubmission): Promise<void> {
  const path = `${s.userId}/${crypto.randomUUID()}.png`;
  const stored = await supabase.storage.from(BUCKET).upload(path, s.signature, { contentType: 'image/png', upsert: false });
  if (stored.error) throw new Error('Your signature could not be saved. Check your connection and try again.');
  const { error } = await supabase.rpc('sign_conduct', { p_version: s.version, p_legal_name: s.legalName, p_signature_path: path });
  if (error) throw new Error(error.message);
}

export async function publishConduct(title: string, body: string): Promise<number> {
  const { data, error } = await supabase.rpc('publish_conduct', { p_title: title, p_body: body });
  if (error) throw new Error(error.message);
  return Number(data);
}

/** Opens a member's signed record (written to the access log) with the signature as a local object URL. */
export async function openMemberSignature(userId: string): Promise<MemberSignature & { signatureUrl: string }> {
  const { data, error } = await supabase.rpc('open_member_identity', { p_user_id: userId });
  if (error) throw new Error(error.message);
  const record = data as MemberSignature;
  const file = await supabase.storage.from(BUCKET).download(record.signature_path);
  if (file.error || !file.data) throw new Error('The signature could not be opened.');
  return { ...record, signatureUrl: URL.createObjectURL(file.data) };
}
