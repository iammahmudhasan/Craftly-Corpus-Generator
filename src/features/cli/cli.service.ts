import { supabase, supabaseUrl } from '../../lib/supabase';
import { isRetryableDatabaseTimeoutError } from '../../lib/networkRetry';
import type { CliApiKey } from '../../types/database';
import type {
  CliKeyAction,
  CliKeyActionResult,
  CliNetworkDeps,
  PostCliKeysActionOptions,
} from './cli.types';

/** Invoke an admin CLI key mutation action on the corpus-upload Edge Function. */
export async function postCliKeysAction<T extends Record<string, unknown>>(
  uploadBaseUrl: string,
  action: CliKeyAction,
  body: Record<string, unknown>,
  options: PostCliKeysActionOptions
): Promise<T> {
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionErr || !accessToken || !supabaseUrl) {
    throw new Error(
      'Your session has expired or Supabase URL is missing. Please sign in again.'
    );
  }

  const res = await options.fetchWithNetworkRetry(
    `${uploadBaseUrl}?action=${action}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    { retries: options.retries ?? 2 }
  );
  const payload = (await res.json().catch(() => ({}))) as CliKeyActionResult<T>;
  if (!res.ok) {
    throw new Error(
      payload.error || `${options.fallbackError} (HTTP ${res.status}).`
    );
  }
  return payload;
}

/** Load CLI keys via Edge Function first and fall back to the direct table query. */
export async function fetchAdminCliKeys(params: {
  userId: string;
  uploadBaseUrl: string;
  networkDeps: CliNetworkDeps;
}): Promise<{ keys: CliApiKey[]; edgeError?: unknown }> {
  const { userId, uploadBaseUrl, networkDeps } = params;
  let edgeFetchError: unknown = null;

  if (supabaseUrl) {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (accessToken) {
      try {
        const payload = await networkDeps.runQueryWithRetry(
          async () => {
            const res = await networkDeps.fetchWithNetworkRetry(
              `${uploadBaseUrl}?action=cli_keys`,
              {
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                },
              },
              { retries: 2 }
            );
            const body = (await res.json().catch(() => ({}))) as {
              keys?: CliApiKey[];
              error?: string;
            };
            if (!res.ok) {
              const errMsg =
                body.error || `Failed to load CLI keys (HTTP ${res.status}).`;
              throw new Error(errMsg);
            }
            return body;
          },
          { retries: 2, retryDelaysMs: [600, 1400] }
        );
        return { keys: Array.isArray(payload.keys) ? payload.keys : [] };
      } catch (edgeErr) {
        edgeFetchError = edgeErr;
        console.warn(
          'Edge Function CLI key fetch failed, trying direct DB fallback:',
          edgeErr
        );
      }
    }
  }

  try {
    const data = await networkDeps.runQueryWithRetry(
      async () => {
        const { data: rowsData, error } = await supabase
          .from('cli_api_keys')
          .select(
            'id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at'
          )
          .order('created_at', { ascending: false });
        if (error) {
          if (!isRetryableDatabaseTimeoutError(error)) {
            throw error;
          }
          throw error;
        }
        return rowsData;
      },
      { retries: 2, retryDelaysMs: [600, 1400] }
    );

    const rows = ((data || []) as CliApiKey[]).map((k) => ({
      ...k,
      is_owner: k.created_by === userId,
      can_copy: false,
    }));
    return { keys: rows };
  } catch (err) {
    throw { err, edgeFetchError };
  }
}
