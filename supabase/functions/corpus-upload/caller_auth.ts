import { sha256Hex } from './static_worker.ts';
import { sessionAssuranceLevel } from './session_aal.ts';
import { jsonResponse } from './upload_http.ts';

export async function authenticateCaller(
  req: Request,
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): Promise<{ userId: string; isAdmin: boolean; authMethod: 'cli_key' | 'jwt'; uploadOnly: boolean } | Response> {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401);
  }

  const isProfileAdminOrCeo = (
    p: { role?: string | null; is_ceo?: boolean | null; position_title?: string | null } | null | undefined
  ): boolean => {
    const normalizedRole = String(p?.role || '').trim().toLowerCase();
    const normalizedTitle = String(p?.position_title || '').trim().toLowerCase();
    return (
      normalizedRole === 'admin' ||
      Boolean(p?.is_ceo) ||
      normalizedTitle === 'ceo' ||
      normalizedTitle === 'chief executive officer' ||
      normalizedTitle === 'interim ceo'
    );
  };

  // Path 1: CLI API key (`cfk_...`): an admin key, or a contributor's upload-only key
  if (token.startsWith('cfk_')) {
    const keyHash = await sha256Hex(token);
    const { data: keyRow, error: keyErr } = await supabaseAdmin
      .from('cli_api_keys')
      .select('id, created_by, is_active, expires_at, scope')
      .eq('key_hash', keyHash)
      .maybeSingle();

    if (keyErr) {
      console.error('[corpus-upload] CLI key lookup error:', keyErr);
      return jsonResponse({ error: 'Failed to authenticate CLI key.' }, 500);
    }
    if (!keyRow || !keyRow.is_active) {
      return jsonResponse({ error: 'Unauthorized or revoked CLI API key.' }, 401);
    }
    if (keyRow.expires_at && new Date(keyRow.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'CLI API key has expired.' }, 401);
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role, is_ceo, position_title')
      .eq('id', keyRow.created_by)
      .maybeSingle();
    const uploadOnly = keyRow.scope === 'upload';
    if (uploadOnly ? !profile : !isProfileAdminOrCeo(profile)) {
      return jsonResponse({ error: 'Forbidden: CLI key creator must hold admin or CEO role.' }, 403);
    }

    await supabaseAdmin
      .from('cli_api_keys')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', keyRow.id);

    return { userId: keyRow.created_by, isAdmin: !uploadOnly, authMethod: 'cli_key', uploadOnly };
  }

  // Path 2: Authenticated Supabase User JWT (Contributor or Admin)
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return jsonResponse({ error: 'Invalid or expired authentication session.' }, 401);
  }

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role, is_ceo, position_title')
    .eq('id', authData.user.id)
    .maybeSingle();
  // Same rule as private.is_current_user_admin(): admin powers need two-step sign-in.
  const isAdmin = isProfileAdminOrCeo(profile) && sessionAssuranceLevel(token) === 'aal2';
  return { userId: authData.user.id, isAdmin, authMethod: 'jwt', uploadOnly: false };
}
