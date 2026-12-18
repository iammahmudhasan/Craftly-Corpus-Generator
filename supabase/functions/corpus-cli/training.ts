// Training exports for the CLI: frozen quality decisions made in the website
// (public.create_training_export). The selection rule lives in SQL only; this
// file just pages through a frozen export. See docs/decisions/0005-training-selection.md.

import { archiveStorage, type ArchiveAudit } from '../_shared/archive_storage.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPORT_FIELDS = 'id, name, policy, summary, archive_count, created_at';
const ITEM_FIELDS = 'corpus_seq, storage_path, sha256, format, tier, unreviewed_weight, cases';

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

const serialFilename = (seq: number) => `corpus_${String(seq).padStart(6, '0')}.zip`;

/**
 * action=training_exports                      -> newest exports first
 * action=training_manifest&export_id=<uuid>    -> one page of archives, ordered by corpus_seq
 *   &after_seq=<n>  page cursor (next_after_seq from the previous page)
 *   &limit=<1..500> page size (default 200)
 *   &urls=1         include signed download URLs (ttl seconds from &ttl)
 * Returns null for any other action.
 */
export async function handleTrainingAction(
  action: string,
  url: URL,
  admin: Admin,
  expiresIn: number,
  headers: Record<string, string>,
  audit?: ArchiveAudit
): Promise<Response | null> {
  if (action === 'training_exports') {
    const { data, error } = await admin.from('training_exports').select(EXPORT_FIELDS).order('created_at', { ascending: false }).limit(50);
    if (error) return json({ error: 'Failed to list training exports.' }, 500, headers);
    return json({ exports: data ?? [] }, 200, headers);
  }
  if (action !== 'training_manifest') return null;

  const exportId = url.searchParams.get('export_id')?.trim() || '';
  if (!UUID_RE.test(exportId)) return json({ error: 'Valid UUID export_id is required.' }, 400, headers);
  const afterSeq = Math.max(Number(url.searchParams.get('after_seq') || '0') || 0, 0);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '200') || 200, 1), 500);
  const withUrls = url.searchParams.get('urls') === '1';

  const { data: exp, error: expError } = await admin.from('training_exports').select(EXPORT_FIELDS).eq('id', exportId).maybeSingle();
  if (expError) return json({ error: 'Failed to read the training export.' }, 500, headers);
  if (!exp) return json({ error: 'Training export not found.' }, 404, headers);

  const { data: rows, error: itemsError } = await admin
    .from('training_export_items')
    .select(ITEM_FIELDS)
    .eq('export_id', exportId)
    .gt('corpus_seq', afterSeq)
    .order('corpus_seq', { ascending: true })
    .limit(limit);
  if (itemsError) return json({ error: 'Failed to read training export items.' }, 500, headers);

  // deno-lint-ignore no-explicit-any
  const items = (rows ?? []).map((r: any) => ({
    corpus_seq: r.corpus_seq,
    filename: serialFilename(r.corpus_seq),
    sha256: r.sha256,
    format: r.format,
    tier: r.tier,
    unreviewed_weight: Number(r.unreviewed_weight),
    cases: r.cases,
    storage_path: r.storage_path as string,
    download_url: null as string | null,
  }));

  if (withUrls && items.length > 0) {
    const { data: signed, error: signError } = await archiveStorage(admin, audit).createSignedUrls(items.map((i: { storage_path: string }) => i.storage_path), expiresIn);
    if (signError) return json({ error: 'Failed to sign download URLs.' }, 500, headers);
    // deno-lint-ignore no-explicit-any
    const byPath = new Map((signed ?? []).map((s: any) => [s.path, s.signedUrl]));
    for (const i of items) i.download_url = (byPath.get(i.storage_path) as string | undefined) ?? null;
  }

  const last = items[items.length - 1];
  return json(
    {
      export: { id: exp.id, name: exp.name, created_at: exp.created_at, policy: exp.policy, archive_count: exp.archive_count },
      items: items.map(({ storage_path: _p, ...rest }: { storage_path: string }) => rest),
      next_after_seq: items.length === limit && last ? last.corpus_seq : null,
      expires_in_seconds: withUrls ? expiresIn : null,
    },
    200,
    headers
  );
}
