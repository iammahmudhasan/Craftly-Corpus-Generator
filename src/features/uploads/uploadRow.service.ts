import { fetchWithNetworkRetry } from '../../lib/networkRetry';
import { supabaseUrl } from '../../lib/supabase';

export async function drainRemainingSerialStorageAlignment(accessToken: string): Promise<void> {
  if (!supabaseUrl || !accessToken) return;
  for (let pass = 0; pass < 80; pass += 1) {
    try {
      const res = await fetchWithNetworkRetry(
        `${supabaseUrl}/functions/v1/corpus-upload?action=align_serial_storage`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ dry_run: false, limit: 100 }),
        },
        { retries: 1, retryDelaysMs: [400], timeoutMs: 30000 }
      );
      if (!res.ok) break;
      const payload = (await res.json().catch(() => ({}))) as {
        done?: boolean;
        remaining_non_canonical?: number;
        renamed?: number;
        parked?: number;
        failed?: number;
      };
      if (
        payload.done ||
        Number(payload.remaining_non_canonical || 0) <= 0 ||
        Number(payload.failed || 0) > 0 ||
        (Number(payload.renamed || 0) === 0 && Number(payload.parked || 0) === 0)
      ) {
        break;
      }
    } catch {
      break;
    }
  }
}
