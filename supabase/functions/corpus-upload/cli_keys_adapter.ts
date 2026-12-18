import { type CliKeyRecord, type CliKeysAdapter } from './cli_keys_handler.ts';

export function createSupabaseCliKeysAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): CliKeysAdapter {
  return {
    async listKeys(): Promise<CliKeyRecord[]> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_keys')
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at, scope')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message || 'Failed to load CLI keys');
      return (data ?? []) as CliKeyRecord[];
    },
    async listOwnerSecretKeyIds(ownerId: string): Promise<string[]> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_key_secrets')
        .select('key_id')
        .eq('created_by', ownerId);
      if (error) throw new Error(error.message || 'Failed to inspect owner CLI key vault');
      return ((data ?? []) as { key_id: string }[]).map((r) => r.key_id);
    },
    async getOwnerDirectory(ownerIds: string[]) {
      const map = new Map<string, { full_name: string | null; email: string | null }>();
      if (ownerIds.length === 0) return map;
      const { data: profilesData } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email')
        .in('id', ownerIds);
      const nameById = new Map<string, string | null>();
      const missingEmailIds = new Set<string>(ownerIds);
      for (const p of (profilesData ?? []) as {
        id: string;
        full_name: string | null;
        email?: string | null;
      }[]) {
        nameById.set(p.id, p.full_name);
        const profileEmail = typeof p.email === 'string' && p.email.trim() ? p.email.trim() : null;
        if (profileEmail) {
          map.set(p.id, { full_name: p.full_name, email: profileEmail });
          missingEmailIds.delete(p.id);
        }
      }
      if (missingEmailIds.size > 0) {
        try {
          let page = 1;
          while (true) {
            const { data: usersPage } = await supabaseAdmin.auth.admin.listUsers({
              page,
              perPage: 1000,
            });
            const users = usersPage?.users ?? [];
            for (const u of users) {
              if (missingEmailIds.has(u.id)) {
                const metaName =
                  typeof u.user_metadata?.full_name === 'string' ? u.user_metadata.full_name.trim() : null;
                map.set(u.id, {
                  full_name: nameById.get(u.id) ?? metaName ?? null,
                  email: u.email ?? null,
                });
                missingEmailIds.delete(u.id);
              }
            }
            if (users.length < 1000 || missingEmailIds.size === 0) break;
            page += 1;
          }
        } catch {
          // Non-fatal: fall back to profile name without blocking CLI key listing
        }
      }
      for (const id of ownerIds) {
        if (!map.has(id)) {
          map.set(id, { full_name: nameById.get(id) ?? null, email: null });
        }
      }
      return map;
    },
    async insertKey(params) {
      const { data, error } = await supabaseAdmin
        .from('cli_api_keys')
        .insert([
          {
            name: params.name,
            key_prefix: params.key_prefix,
            key_hash: params.key_hash,
            created_by: params.created_by,
            scope: params.scope,
            is_active: true,
          },
        ])
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at, scope')
        .single();
      if (error || !data) throw new Error(error?.message || 'Failed to insert CLI key');
      return data as CliKeyRecord;
    },
    async insertKeySecret(params) {
      const { error } = await supabaseAdmin.from('cli_api_key_secrets').insert([
        {
          key_id: params.key_id,
          created_by: params.created_by,
          encrypted_token: params.encrypted_token,
        },
      ]);
      if (error) throw new Error(error.message || 'Failed to persist CLI key secret');
    },
    async getKeyById(keyId: string): Promise<CliKeyRecord | null> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_keys')
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at, scope')
        .eq('id', keyId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'Failed to lookup CLI key');
      return (data as CliKeyRecord | null) ?? null;
    },
    async getEncryptedToken(keyId: string, ownerId: string): Promise<string | null> {
      const { data, error } = await supabaseAdmin
        .from('cli_api_key_secrets')
        .select('encrypted_token')
        .eq('key_id', keyId)
        .eq('created_by', ownerId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'Failed to read encrypted CLI key');
      return (data as { encrypted_token?: string } | null)?.encrypted_token ?? null;
    },
    async revokeKey(keyId: string): Promise<boolean> {
      const { error } = await supabaseAdmin
        .from('cli_api_keys')
        .update({ is_active: false })
        .eq('id', keyId);
      if (error) throw new Error(error.message || 'Failed to revoke CLI key');
      return true;
    },
    async deleteKey(keyId: string): Promise<boolean> {
      const { error } = await supabaseAdmin.from('cli_api_keys').delete().eq('id', keyId);
      if (error) throw new Error(error.message || 'Failed to delete CLI key');
      return true;
    },
  };
}
