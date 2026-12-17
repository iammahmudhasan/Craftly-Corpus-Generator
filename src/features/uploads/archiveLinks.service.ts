import { fetchWithNetworkRetry } from '../../lib/networkRetry';
import { supabase, supabaseUrl } from '../../lib/supabase';

export interface ArchiveLink {
  path: string;
  signedUrl: string | null;
  error: string | null;
}

const LINK_CHUNK = 100;

/**
 * Short-lived download links for corpus archives, wherever they are stored
 * (Cloudflare R2 or Supabase Storage). The edge function applies the bucket's
 * read rule: your own folder, or any folder for admins.
 */
export async function createArchiveLinks(paths: string[], expiresIn: number): Promise<ArchiveLink[]> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return [];
  if (!supabaseUrl) throw new Error('Supabase URL is not configured.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Session expired — please sign in again.');

  const links: ArchiveLink[] = [];
  for (let i = 0; i < unique.length; i += LINK_CHUNK) {
    const res = await fetchWithNetworkRetry(
      `${supabaseUrl}/functions/v1/corpus-upload?action=archive_links`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: unique.slice(i, i + LINK_CHUNK), expires_in: expiresIn }),
      },
      { retries: 2, retryDelaysMs: [300, 900], timeoutMs: 20000 }
    );
    const payload = (await res.json().catch(() => ({}))) as { results?: ArchiveLink[]; error?: string };
    if (!res.ok || !Array.isArray(payload.results)) {
      throw new Error(payload.error || `HTTP ${res.status} while creating download links`);
    }
    links.push(...payload.results);
  }
  return links;
}

/** One archive's download link; throws when it cannot be opened. */
export async function createArchiveLink(path: string, expiresIn: number): Promise<string> {
  const [link] = await createArchiveLinks([path], expiresIn);
  if (!link?.signedUrl) throw new Error(link?.error || 'Failed to generate signed download URL');
  return link.signedUrl;
}
