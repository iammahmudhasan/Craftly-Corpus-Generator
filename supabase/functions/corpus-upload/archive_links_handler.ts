// POST ?action=archive_links -> short-lived download links for corpus archives,
// from R2 or Supabase Storage. Same access rule as the bucket's read policy:
// a caller may open archives in their own folder; admins may open any.

import { archiveStorage } from '../_shared/archive_storage.ts';

const MAX_PATHS = 100;
const SAFE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,200}\.zip$/i;

export function canOpenArchive(caller: { userId: string; isAdmin: boolean }, path: string): boolean {
  if (typeof path !== 'string' || !SAFE_PATH.test(path) || path.includes('..')) return false;
  return caller.isAdmin || path.split('/')[0].toLowerCase() === caller.userId.toLowerCase();
}

export async function handleArchiveLinks(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  caller: { userId: string; isAdmin: boolean },
  body: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  const raw = Array.isArray(body.paths) ? body.paths : [];
  const paths = [...new Set(raw.filter((p): p is string => typeof p === 'string'))];
  if (paths.length === 0 || paths.length > MAX_PATHS) {
    return { status: 400, body: { error: `paths must list 1-${MAX_PATHS} archive paths.` } };
  }
  const expiresIn = Math.min(600, Math.max(30, Number.isFinite(Number(body.expires_in)) ? Math.floor(Number(body.expires_in)) : 60));
  const allowed = paths.filter((p) => canOpenArchive(caller, p));
  const denied = new Set(paths.filter((p) => !allowed.includes(p)));

  const results: { path: string; signedUrl: string | null; error: string | null }[] = [];
  if (allowed.length > 0) {
    const { data, error } = await archiveStorage(supabaseAdmin, { actor: caller.userId, source: 'archive_links' }).createSignedUrls(allowed, expiresIn);
    if (error) return { status: 502, body: { error: error.message } };
    results.push(...(data ?? []));
  }
  for (const p of denied) results.push({ path: p, signedUrl: null, error: 'Forbidden' });
  return { status: 200, body: { results, expires_in: expiresIn } };
}
