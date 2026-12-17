import { fetchAllRows } from './storage_inventory.ts';

export async function listContributorsSummary(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
) {
  const fetchStatsByUser = async () => {
    const statsByUser = new Map<string, { upload_count: number; total_size_bytes: number }>();
    try {
      const { data, error } = await supabaseAdmin.rpc('get_corpus_contributor_stats');
      if (!error && Array.isArray(data)) {
        for (const row of data as {
          uploaded_by?: string | null;
          upload_count?: number | string | null;
          total_size_bytes?: number | string | null;
        }[]) {
          if (!row.uploaded_by) continue;
          statsByUser.set(row.uploaded_by, {
            upload_count: Number(row.upload_count || 0),
            total_size_bytes: Number(row.total_size_bytes || 0),
          });
        }
        return statsByUser;
      }
    } catch {
      // Fallback to direct row scan if RPC is not yet deployed
    }

    const uploadRows = await fetchAllRows<{ uploaded_by: string | null; file_size_bytes: number | null }>(
      (from, to) =>
        supabaseAdmin
          .from('corpus_uploads')
          .select('uploaded_by, file_size_bytes')
          .eq('is_trashed', false)
          .range(from, to)
    );
    for (const row of uploadRows) {
      if (!row.uploaded_by) continue;
      const prev = statsByUser.get(row.uploaded_by) ?? { upload_count: 0, total_size_bytes: 0 };
      prev.upload_count += 1;
      prev.total_size_bytes += Number(row.file_size_bytes || 0);
      statsByUser.set(row.uploaded_by, prev);
    }
    return statsByUser;
  };

  const fetchAuthUsersDirectory = async () => {
    const emailById = new Map<string, string>();
    const metaNameById = new Map<string, string>();
    let page = 1;
    while (true) {
      const { data: usersPage, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (usersErr) {
        throw new Error(usersErr.message || 'Failed to list auth users');
      }
      const users = usersPage?.users ?? [];
      for (const u of users) {
        if (u.email) emailById.set(u.id, u.email);
        const metaName =
          typeof u.user_metadata?.full_name === 'string' ? u.user_metadata.full_name.trim() : '';
        if (metaName) metaNameById.set(u.id, metaName);
      }
      if (users.length < 1000) break;
      page += 1;
    }
    return { emailById, metaNameById };
  };

  const [profilesRes, statsByUser] = await Promise.all([
    supabaseAdmin.from('profiles').select('id, email, full_name, avatar_url, role, created_at'),
    fetchStatsByUser(),
  ]);

  if (profilesRes.error) {
    throw new Error(profilesRes.error.message || 'Failed to load profiles');
  }

  const profileRows = (profilesRes.data ?? []) as {
    id: string;
    email?: string | null;
    full_name: string | null;
    avatar_url?: string | null;
    role: string;
  }[];
  const profileIdsWithEmail = new Set(
    profileRows.filter((p) => typeof p.email === 'string' && p.email.trim().length > 0).map((p) => p.id)
  );
  const needsAuthFallback =
    profileRows.some((p) => !profileIdsWithEmail.has(p.id)) ||
    Array.from(statsByUser.keys()).some((uid) => !profileIdsWithEmail.has(uid));

  const authDirectory = needsAuthFallback
    ? await fetchAuthUsersDirectory().catch(() => ({
        emailById: new Map<string, string>(),
        metaNameById: new Map<string, string>(),
      }))
    : { emailById: new Map<string, string>(), metaNameById: new Map<string, string>() };

  const { emailById, metaNameById } = authDirectory;

  const contributorsById = new Map<
    string,
    {
      id: string;
      email: string | null;
      full_name: string | null;
      avatar_url: string | null;
      role: string;
      is_admin: boolean;
      upload_count: number;
      total_size_bytes: number;
    }
  >();

  for (const p of profileRows) {
    const stats = statsByUser.get(p.id) ?? { upload_count: 0, total_size_bytes: 0 };
    const normalizedRole = String(p.role || 'contributor').trim().toLowerCase();
    contributorsById.set(p.id, {
      id: p.id,
      email: (typeof p.email === 'string' && p.email.trim()) || emailById.get(p.id) || null,
      full_name: p.full_name || metaNameById.get(p.id) || null,
      avatar_url: p.avatar_url ?? null,
      role: normalizedRole,
      is_admin: normalizedRole === 'admin',
      upload_count: stats.upload_count,
      total_size_bytes: stats.total_size_bytes,
    });
  }

  for (const [uid, stats] of statsByUser.entries()) {
    if (!contributorsById.has(uid)) {
      contributorsById.set(uid, {
        id: uid,
        email: emailById.get(uid) ?? null,
        full_name: metaNameById.get(uid) ?? null,
        avatar_url: null,
        role: 'contributor',
        is_admin: false,
        upload_count: stats.upload_count,
        total_size_bytes: stats.total_size_bytes,
      });
    }
  }

  return Array.from(contributorsById.values()).sort((a, b) => {
    if (b.upload_count !== a.upload_count) return b.upload_count - a.upload_count;
    return (a.full_name || a.email || a.id).localeCompare(b.full_name || b.email || b.id);
  });
}

export async function listPublicLeaderboardEntries(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
) {
  // Primary path: read trigger-maintained RPC or leaderboard table (both Admins & Contributors)
  const [rpcRes, tableRes] = await Promise.all([
    supabaseAdmin.rpc('get_corpus_leaderboard'),
    supabaseAdmin
      .from('corpus_leaderboard_stats')
      .select(
        'user_id, display_name, avatar_url, position_title, active_count, training_count, completed_count, qc_passed_count, total_size_bytes, last_upload_at, updated_at'
      )
      .gt('active_count', 0)
      .order('active_count', { ascending: false })
      .order('completed_count', { ascending: false })
      .order('total_size_bytes', { ascending: false }),
  ]);

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    return rpcRes.data;
  }

  if (!tableRes.error && Array.isArray(tableRes.data)) {
    return tableRes.data;
  }

  // Fallback path (before SQL migration is applied): aggregate all active uploaders without email PII
  const [profilesRes, statsRpcRes] = await Promise.all([
    supabaseAdmin.from('profiles').select('id, full_name, avatar_url, position_title, role'),
    supabaseAdmin.rpc('get_corpus_contributor_stats'),
  ]);

  const profileById = new Map<
    string,
    { full_name: string | null; avatar_url: string | null; position_title: string | null; role: string }
  >();
  for (const p of (profilesRes.data ?? []) as {
    id: string;
    full_name?: string | null;
    avatar_url?: string | null;
    position_title?: string | null;
    role?: string | null;
  }[]) {
    const normalizedRole = String(p.role || 'contributor').trim().toLowerCase();
    profileById.set(p.id, {
      full_name: p.full_name ?? null,
      avatar_url: p.avatar_url ?? null,
      position_title: p.position_title ?? null,
      role: normalizedRole,
    });
  }

  if (!statsRpcRes.error && Array.isArray(statsRpcRes.data)) {
    return (statsRpcRes.data as {
      uploaded_by?: string | null;
      upload_count?: number | string | null;
      total_size_bytes?: number | string | null;
    }[])
      .filter((r) => Boolean(r.uploaded_by) && Number(r.upload_count || 0) > 0)
      .map((r) => {
        const uid = String(r.uploaded_by);
        const prof = profileById.get(uid);
        const role = prof?.role === 'admin' ? 'admin' : 'contributor';
        return {
          user_id: uid,
          display_name: prof?.full_name?.trim() || 'Contributor',
          avatar_url: prof?.avatar_url ?? null,
          position_title: prof?.position_title?.trim() || (role === 'admin' ? 'Admin' : 'Contributor'),
          role,
          active_count: Number(r.upload_count || 0),
          training_count: 0,
          completed_count: 0,
          qc_passed_count: 0,
          total_size_bytes: Number(r.total_size_bytes || 0),
          last_upload_at: null,
          updated_at: new Date().toISOString(),
        };
      });
  }

  const uploadRows = await fetchAllRows<{
    uploaded_by: string | null;
    file_size_bytes: number | null;
    status: string | null;
    training_status: string | null;
    quality_status: string | null;
    created_at: string | null;
  }>((from, to) =>
    supabaseAdmin
      .from('corpus_uploads')
      .select('uploaded_by, file_size_bytes, status, training_status, quality_status, created_at')
      .eq('is_trashed', false)
      .neq('status', 'failed')
      .range(from, to)
  );

  const byUser = new Map<
    string,
    {
      active_count: number;
      training_count: number;
      completed_count: number;
      qc_passed_count: number;
      total_size_bytes: number;
      last_upload_at: string | null;
    }
  >();

  for (const row of uploadRows) {
    if (!row.uploaded_by) continue;
    const prev = byUser.get(row.uploaded_by) ?? {
      active_count: 0,
      training_count: 0,
      completed_count: 0,
      qc_passed_count: 0,
      total_size_bytes: 0,
      last_upload_at: null,
    };
    prev.active_count += 1;
    if (row.training_status === 'in_training') prev.training_count += 1;
    if (row.training_status === 'completed' || row.status === 'completed') prev.completed_count += 1;
    if (row.quality_status === 'quality_passed') prev.qc_passed_count += 1;
    prev.total_size_bytes += Number(row.file_size_bytes || 0);
    if (row.created_at && (!prev.last_upload_at || row.created_at > prev.last_upload_at)) {
      prev.last_upload_at = row.created_at;
    }
    byUser.set(row.uploaded_by, prev);
  }

  return Array.from(byUser.entries())
    .map(([uid, stats]) => {
      const prof = profileById.get(uid);
      const role = prof?.role === 'admin' ? 'admin' : 'contributor';
      return {
        user_id: uid,
        display_name: prof?.full_name?.trim() || 'Contributor',
        avatar_url: prof?.avatar_url ?? null,
        position_title: prof?.position_title?.trim() || (role === 'admin' ? 'Admin' : 'Contributor'),
        role,
        ...stats,
        updated_at: new Date().toISOString(),
      };
    })
    .sort((a, b) => b.active_count - a.active_count || b.total_size_bytes - a.total_size_bytes);
}
