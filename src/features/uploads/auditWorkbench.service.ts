import { supabase, supabaseUrl } from '../../lib/supabase';
import type { AuditReferenceArchive, CliApiKey } from '../../types/database';
import { askServer } from '../../lib/askServer';

async function getAccessTokenOrNull(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token ?? null;
}

async function requireAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (error || !token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return token;
}

export async function fetchAuditReferenceArchive(): Promise<AuditReferenceArchive | null> {
  if (!supabaseUrl) return null;
  const accessToken = await getAccessTokenOrNull();
  if (!accessToken) return null;
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=audit_reference`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const payload = (await res.json()) as { reference?: AuditReferenceArchive | null };
  return payload.reference ?? null;
}

export async function fetchAdminCliKeys(): Promise<CliApiKey[]> {
  if (!supabaseUrl) return [];
  const accessToken = await getAccessTokenOrNull();
  if (!accessToken) return [];
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=cli_keys`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const payload = (await res.json()) as { keys?: CliApiKey[] };
  return (Array.isArray(payload.keys) ? payload.keys : []).filter((k) => k.is_active);
}

export async function uploadAuditReferenceZip(file: File): Promise<AuditReferenceArchive> {
  const accessToken = await requireAccessToken();
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=audit_reference`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/zip',
      'X-Original-Filename': file.name,
    },
    body: file,
  });
  const payload = (await res.json().catch(() => ({}))) as {
    reference?: AuditReferenceArchive | null;
    error?: string;
  };
  if (!res.ok || !payload.reference) {
    throw new Error(payload.error || `Failed to upload reference ZIP (HTTP ${res.status}).`);
  }
  return payload.reference;
}

export async function deleteAuditReferenceZip(): Promise<void> {
  const accessToken = await requireAccessToken();
  const res = await askServer(
    `${supabaseUrl}/functions/v1/corpus-upload?action=audit_reference_delete`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || `Failed to remove reference ZIP (HTTP ${res.status}).`);
  }
}

export async function createAdminAgentKey(
  label: string
): Promise<{ key: CliApiKey; token: string }> {
  const accessToken = await requireAccessToken();
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=cli_keys_create`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: label }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    key?: CliApiKey;
    token?: string;
    error?: string;
  };
  if (!res.ok || !payload.token || !payload.key) {
    throw new Error(payload.error || `Failed to generate agent key (HTTP ${res.status}).`);
  }
  return { key: payload.key, token: payload.token };
}

export async function copyAdminAgentKeyToken(keyId: string): Promise<string | null> {
  const accessToken = await getAccessTokenOrNull();
  if (!accessToken) return null;
  const res = await askServer(`${supabaseUrl}/functions/v1/corpus-upload?action=cli_keys_copy`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ keyId }),
  });
  if (!res.ok) return null;
  const payload = (await res.json().catch(() => ({}))) as { token?: string };
  return payload.token ?? null;
}
