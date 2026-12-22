import { supabase } from '../../lib/supabase';
import type { ConductStatus, ConductSubmission, MemberIdentity } from './conduct.types';

const BUCKET = 'member-identity';
const MAX_SIDE = 2000;

export async function fetchMyConduct(withText = false): Promise<ConductStatus> {
  const { data, error } = await supabase.rpc('my_conduct', { p_with_text: withText });
  if (error) throw new Error(error.message);
  return data as ConductStatus;
}

/** Redraws a photo as a JPEG of at most 2000 px: small enough to upload anywhere, and without the place it was taken. */
async function cleanPhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${file.name} could not be opened. Use a JPG, PNG or PDF.`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot prepare the photo.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This browser cannot prepare the photo.');
  return blob;
}

async function store(userId: string, blob: Blob, ext: 'png' | 'jpg' | 'pdf'): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const contentType = { png: 'image/png', jpg: 'image/jpeg', pdf: 'application/pdf' }[ext];
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType, upsert: false });
  if (error) throw new Error('A file could not be uploaded. Check your connection and try again.');
  return path;
}

export async function signConduct(s: ConductSubmission): Promise<void> {
  const idPaths: string[] = [];
  for (const file of s.idFiles) {
    idPaths.push(file.type === 'application/pdf' ? await store(s.userId, file, 'pdf') : await store(s.userId, await cleanPhoto(file), 'jpg'));
  }
  const signaturePath = await store(s.userId, s.signature, 'png');
  const { error } = await supabase.rpc('sign_conduct', {
    p_version: s.version,
    p_legal_name: s.legalName,
    p_signature_path: signaturePath,
    p_id_kind: s.idKind,
    p_id_paths: idPaths.length ? idPaths : null,
  });
  if (error) throw new Error(error.message);
}

export async function publishConduct(title: string, body: string): Promise<number> {
  const { data, error } = await supabase.rpc('publish_conduct', { p_title: title, p_body: body });
  if (error) throw new Error(error.message);
  return Number(data);
}

/** Opens a member's signed record (written to the access log) with its files as local object URLs. */
export async function openMemberIdentity(userId: string): Promise<MemberIdentity & { signatureUrl: string; documents: { url: string; isPdf: boolean }[] }> {
  const { data, error } = await supabase.rpc('open_member_identity', { p_user_id: userId });
  if (error) throw new Error(error.message);
  const record = data as MemberIdentity;
  const load = async (path: string) => {
    const res = await supabase.storage.from(BUCKET).download(path);
    if (res.error || !res.data) throw new Error('The files could not be opened.');
    return URL.createObjectURL(res.data);
  };
  const [signatureUrl, ...urls] = await Promise.all([record.signature_path, ...record.id_paths].map(load));
  return { ...record, signatureUrl, documents: urls.map((url, i) => ({ url, isPdf: record.id_paths[i].endsWith('.pdf') })) };
}
