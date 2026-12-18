import { sha256Hex } from './static_worker.ts';
import { MAX_ACTIVE_UPLOAD_KEYS } from './upload_scope.ts';

export type CliKeyScope = 'admin' | 'upload';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CliKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  created_by: string;
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
  /** 'admin' (all actions, admin owner) or 'upload' (uploads only). Missing means admin. */
  scope?: CliKeyScope;
}

export interface CliKeyView extends CliKeyRecord {
  owner_name: string | null;
  owner_email: string | null;
  is_owner: boolean;
  can_copy: boolean;
}

export interface CliKeysAdapter {
  listKeys(): Promise<CliKeyRecord[]>;
  listOwnerSecretKeyIds(ownerId: string): Promise<string[]>;
  getOwnerDirectory(ownerIds: string[]): Promise<Map<string, { full_name: string | null; email: string | null }>>;
  insertKey(params: {
    name: string;
    key_prefix: string;
    key_hash: string;
    created_by: string;
    scope: CliKeyScope;
  }): Promise<CliKeyRecord>;
  insertKeySecret(params: {
    key_id: string;
    created_by: string;
    encrypted_token: string;
  }): Promise<void>;
  getKeyById(keyId: string): Promise<CliKeyRecord | null>;
  getEncryptedToken(keyId: string, ownerId: string): Promise<string | null>;
  revokeKey(keyId: string): Promise<boolean>;
  deleteKey(keyId: string): Promise<boolean>;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveVaultKey(secretSeed: string): Promise<CryptoKey> {
  if (!secretSeed) {
    throw new Error('Server missing CLI key encryption seed.');
  }
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${secretSeed}:craftly-cli-key-vault-v1`)
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptCliToken(rawToken: string, secretSeed: string): Promise<string> {
  const key = await deriveVaultKey(secretSeed);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(rawToken);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(ciphertext)}`;
}

export async function decryptCliToken(payload: string, secretSeed: string): Promise<string> {
  const parts = payload.split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted CLI key format.');
  }
  const key = await deriveVaultKey(secretSeed);
  const iv = base64ToBytes(parts[1]);
  const ciphertext = base64ToBytes(parts[2]);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    new Uint8Array(ciphertext)
  );
  return new TextDecoder().decode(plaintext);
}

export function generateRawCliKey(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `cfk_live_${hex}`;
}

export async function listAdminCliKeys(
  adapter: CliKeysAdapter,
  params: { callerUserId: string; isAdmin: boolean }
): Promise<{ httpStatus: number; body: { keys: CliKeyView[] } | { error: string } }> {
  // Admins see every key; a contributor sees only their own (upload) keys.

  const [allKeys, ownerSecretIds] = await Promise.all([
    adapter.listKeys(),
    adapter.listOwnerSecretKeyIds(params.callerUserId),
  ]);
  const keys = params.isAdmin ? allKeys : allKeys.filter((k) => k.created_by === params.callerUserId);
  const secretSet = new Set(ownerSecretIds);
  const ownerIds = Array.from(new Set(keys.map((k) => k.created_by).filter(Boolean)));
  const ownerDir = ownerIds.length > 0 ? await adapter.getOwnerDirectory(ownerIds) : new Map();

  const views: CliKeyView[] = keys.map((k) => {
    const isOwner = k.created_by === params.callerUserId;
    const ownerInfo = ownerDir.get(k.created_by);
    return {
      ...k,
      owner_name: ownerInfo?.full_name ?? null,
      owner_email: ownerInfo?.email ?? null,
      is_owner: isOwner,
      can_copy: isOwner && secretSet.has(k.id),
    };
  });

  return { httpStatus: 200, body: { keys: views } };
}

export async function createAdminCliKey(
  adapter: CliKeysAdapter,
  params: { callerUserId: string; isAdmin: boolean; name: unknown; secretSeed: string; scope?: unknown }
): Promise<{ httpStatus: number; body: { key: CliKeyView; token: string } | { error: string } }> {
  // Admins choose (default admin); contributors may only create upload keys, a few at a time.
  if (!params.isAdmin && params.scope === 'admin') {
    return { httpStatus: 403, body: { error: 'Forbidden: only admins can create admin CLI keys.' } };
  }
  const scope: CliKeyScope = params.isAdmin && params.scope !== 'upload' ? 'admin' : 'upload';
  if (!params.isAdmin) {
    const now = Date.now();
    const active = (await adapter.listKeys()).filter(
      (k) =>
        k.created_by === params.callerUserId &&
        k.is_active &&
        !(k.expires_at && new Date(k.expires_at).getTime() <= now),
    );
    if (active.length >= MAX_ACTIVE_UPLOAD_KEYS) {
      return {
        httpStatus: 429,
        body: { error: `You already have ${MAX_ACTIVE_UPLOAD_KEYS} active upload keys. Revoke one first.` },
      };
    }
  }

  const cleanName =
    typeof params.name === 'string' && params.name.trim().length > 0
      ? params.name.trim().slice(0, 120)
      : 'CLI Agent Key';

  const rawToken = generateRawCliKey();
  const keyPrefix = rawToken.slice(0, 16);
  const keyHash = await sha256Hex(rawToken);
  const encryptedToken = await encryptCliToken(rawToken, params.secretSeed);

  const inserted = await adapter.insertKey({
    name: cleanName,
    key_prefix: keyPrefix,
    key_hash: keyHash,
    created_by: params.callerUserId,
    scope,
  });

  try {
    await adapter.insertKeySecret({
      key_id: inserted.id,
      created_by: params.callerUserId,
      encrypted_token: encryptedToken,
    });
  } catch (err) {
    // Clean up parent row if vault write fails so state stays consistent
    await adapter.deleteKey(inserted.id).catch(() => false);
    throw err;
  }

  const ownerDir = await adapter.getOwnerDirectory([params.callerUserId]);
  const ownerInfo = ownerDir.get(params.callerUserId);

  return {
    httpStatus: 201,
    body: {
      key: {
        ...inserted,
        owner_name: ownerInfo?.full_name ?? null,
        owner_email: ownerInfo?.email ?? null,
        is_owner: true,
        can_copy: true,
      },
      token: rawToken,
    },
  };
}

async function resolveOwnedCliKey(
  adapter: CliKeysAdapter,
  params: { callerUserId: string; isAdmin: boolean; keyId: unknown },
  actionVerb: 'copy' | 'revoke' | 'delete'
): Promise<{ keyRow: CliKeyRecord } | { httpStatus: number; body: { error: string } }> {
  if (typeof params.keyId !== 'string' || !UUID_REGEX.test(params.keyId.trim())) {
    return { httpStatus: 400, body: { error: 'Valid keyId UUID is required.' } };
  }

  const keyId = params.keyId.trim().toLowerCase();
  const keyRow = await adapter.getKeyById(keyId);
  if (!keyRow) {
    return { httpStatus: 404, body: { error: 'CLI key not found.' } };
  }

  // Strict isolation: only the person who created the key may copy, revoke, or delete it
  if (keyRow.created_by !== params.callerUserId) {
    return {
      httpStatus: 403,
      body: {
        error: `Forbidden: only the person who created this CLI key can ${actionVerb} it.`,
      },
    };
  }

  return { keyRow };
}

export async function copyOwnedCliKey(
  adapter: CliKeysAdapter,
  params: { callerUserId: string; isAdmin: boolean; keyId: unknown; secretSeed: string }
): Promise<{ httpStatus: number; body: { keyId: string; token: string } | { error: string } }> {
  const resolved = await resolveOwnedCliKey(adapter, params, 'copy');
  if ('httpStatus' in resolved) return resolved;

  const { keyRow } = resolved;
  const encryptedToken = await adapter.getEncryptedToken(keyRow.id, params.callerUserId);
  if (!encryptedToken) {
    return {
      httpStatus: 404,
      body: {
        error:
          'Secret is unavailable for this legacy key. Generate a new key to enable owner re-copy.',
      },
    };
  }

  const token = await decryptCliToken(encryptedToken, params.secretSeed);
  return { httpStatus: 200, body: { keyId: keyRow.id, token } };
}

export async function revokeOwnedCliKey(
  adapter: CliKeysAdapter,
  params: { callerUserId: string; isAdmin: boolean; keyId: unknown }
): Promise<{ httpStatus: number; body: { ok: true; keyId: string; is_active: false } | { error: string } }> {
  const resolved = await resolveOwnedCliKey(adapter, params, 'revoke');
  if ('httpStatus' in resolved) return resolved;

  await adapter.revokeKey(resolved.keyRow.id);
  return { httpStatus: 200, body: { ok: true, keyId: resolved.keyRow.id, is_active: false } };
}

export async function deleteOwnedCliKey(
  adapter: CliKeysAdapter,
  params: { callerUserId: string; isAdmin: boolean; keyId: unknown }
): Promise<{ httpStatus: number; body: { ok: true; keyId: string } | { error: string } }> {
  const resolved = await resolveOwnedCliKey(adapter, params, 'delete');
  if ('httpStatus' in resolved) return resolved;

  await adapter.deleteKey(resolved.keyRow.id);
  return { httpStatus: 200, body: { ok: true, keyId: resolved.keyRow.id } };
}
