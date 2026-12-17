import { type RouteContext } from './route_context.ts';
import { sha256Hex } from './static_worker.ts';
import { AUDIT_REF_BUCKET, jsonResponse, MAX_AUDIT_REF_BYTES } from './upload_http.ts';

export async function handleAuditReference(ctx: RouteContext): Promise<Response> {
  const { req, url, action, caller, supabaseAdmin } = ctx;
  if (!caller.isAdmin) {
    return jsonResponse(
      { error: 'Forbidden: admin access is required to manage Audit Reference archives.' },
      403
    );
  }

  if (action === 'audit_reference_delete' || req.method === 'DELETE') {
    if (req.method !== 'POST' && req.method !== 'DELETE') {
      return jsonResponse({ code: 'method_not_allowed', allow: ['POST', 'DELETE'] }, 405);
    }
    const { data: existingRefs, error: listErr } = await supabaseAdmin
      .from('audit_reference_archives')
      .select('id, storage_path')
      .eq('is_active', true);
    if (listErr) {
      return jsonResponse({ error: listErr.message }, 500);
    }
    const rows = (existingRefs ?? []) as { id: string; storage_path: string }[];
    const paths = rows.map((r) => r.storage_path).filter(Boolean);
    if (paths.length > 0) {
      await supabaseAdmin.storage.from(AUDIT_REF_BUCKET).remove(paths);
    }
    if (rows.length > 0) {
      const { error: delErr } = await supabaseAdmin
        .from('audit_reference_archives')
        .delete()
        .in('id', rows.map((r) => r.id));
      if (delErr) {
        return jsonResponse({ error: delErr.message }, 500);
      }
    }
    return jsonResponse({ ok: true, deleted_count: rows.length, reference: null });
  }

  if (req.method === 'GET') {
    const { data: refRow, error: refErr } = await supabaseAdmin
      .from('audit_reference_archives')
      .select('id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, mime_type, notes, is_active, created_at, updated_at')
      .eq('is_active', true)
      .maybeSingle();
    if (refErr) {
      return jsonResponse({ error: refErr.message }, 500);
    }
    if (!refRow) {
      return jsonResponse({ ok: true, reference: null });
    }
    const { data: signedData } = await supabaseAdmin.storage
      .from(AUDIT_REF_BUCKET)
      .createSignedUrl(refRow.storage_path, 120);
    return jsonResponse({
      ok: true,
      reference: {
        ...refRow,
        download_url: signedData?.signedUrl ?? null,
        expires_in_seconds: signedData?.signedUrl ? 120 : null,
      },
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['GET', 'POST', 'DELETE'] }, 405);
  }

  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  let originalFilename =
    req.headers.get('x-original-filename')?.trim() ||
    url.searchParams.get('filename')?.trim() ||
    'reference-corpus.zip';
  let notes: string | null =
    req.headers.get('x-quality-notes')?.trim() ||
    url.searchParams.get('notes')?.trim() ||
    null;
  let zipBytes: Uint8Array;

  if (contentType.includes('application/json')) {
    let bodyParams: Record<string, unknown> = {};
    try {
      bodyParams = JSON.parse(await req.text()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }
    if (typeof bodyParams.original_filename === 'string' && bodyParams.original_filename.trim()) {
      originalFilename = bodyParams.original_filename.trim();
    } else if (typeof bodyParams.filename === 'string' && bodyParams.filename.trim()) {
      originalFilename = bodyParams.filename.trim();
    }
    if (typeof bodyParams.notes === 'string' && bodyParams.notes.trim()) {
      notes = bodyParams.notes.trim();
    }
    const b64 =
      typeof bodyParams.archive_base64 === 'string' ? bodyParams.archive_base64.trim() : '';
    if (!b64) {
      return jsonResponse({ error: 'archive_base64 is required.' }, 400);
    }
    try {
      const bin = atob(b64);
      zipBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) zipBytes[i] = bin.charCodeAt(i);
    } catch {
      return jsonResponse({ error: 'Invalid base64 archive payload.' }, 400);
    }
  } else {
    zipBytes = new Uint8Array(await req.arrayBuffer());
  }

  const safeFilename =
    originalFilename.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+/, '') ||
    'reference-corpus.zip';
  const normalizedZipFilename = safeFilename.toLowerCase().endsWith('.zip')
    ? safeFilename
    : `${safeFilename}.zip`;

  if (zipBytes.length === 0 || zipBytes.length > MAX_AUDIT_REF_BYTES) {
    return jsonResponse(
      { error: `Reference ZIP size must be between 1 and ${MAX_AUDIT_REF_BYTES} bytes.` },
      400
    );
  }
  if (zipBytes.length < 22 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
    return jsonResponse({ error: 'Uploaded file must be a valid .zip archive.' }, 400);
  }

  const refSha256 = await sha256Hex(zipBytes);
  const storagePath = `references/${crypto.randomUUID()}_${normalizedZipFilename}`;

  const { error: uploadErr } = await supabaseAdmin.storage
    .from(AUDIT_REF_BUCKET)
    .upload(storagePath, zipBytes, {
      contentType: 'application/zip',
      upsert: false,
    });
  if (uploadErr) {
    return jsonResponse(
      { error: `Failed to store reference archive: ${uploadErr.message}` },
      500
    );
  }

  // Remove prior active reference row(s) & old storage files cleanly so only one active reference sits in Audit
  const { data: priorRows } = await supabaseAdmin
    .from('audit_reference_archives')
    .select('id, storage_path')
    .eq('is_active', true);

  if (Array.isArray(priorRows) && priorRows.length > 0) {
    const oldPaths = priorRows
      .map((r: { storage_path?: string }) => r.storage_path)
      .filter((p): p is string => Boolean(p && p !== storagePath));
    await supabaseAdmin
      .from('audit_reference_archives')
      .delete()
      .in(
        'id',
        priorRows.map((r: { id: string }) => r.id)
      );
    if (oldPaths.length > 0) {
      await supabaseAdmin.storage.from(AUDIT_REF_BUCKET).remove(oldPaths);
    }
  }

  const { data: insertedRef, error: insertErr } = await supabaseAdmin
    .from('audit_reference_archives')
    .insert({
      uploaded_by: caller.userId,
      original_filename: normalizedZipFilename,
      storage_path: storagePath,
      file_size_bytes: zipBytes.length,
      sha256: refSha256,
      mime_type: 'application/zip',
      notes: notes ? notes.slice(0, 1000) : null,
      is_active: true,
    })
    .select('id, uploaded_by, original_filename, storage_path, file_size_bytes, sha256, mime_type, notes, is_active, created_at, updated_at')
    .single();

  if (insertErr || !insertedRef) {
    await supabaseAdmin.storage.from(AUDIT_REF_BUCKET).remove([storagePath]);
    return jsonResponse(
      { error: insertErr?.message || 'Failed to record audit reference archive.' },
      500
    );
  }

  await supabaseAdmin.from('corpus_intake_events').insert({
    batch_id: null,
    event_type: 'audit_reference_uploaded',
    actor_id: caller.userId,
    source_sha256: refSha256,
    payload: {
      reference_id: insertedRef.id,
      original_filename: normalizedZipFilename,
      file_size_bytes: zipBytes.length,
    },
  });

  const { data: signedData } = await supabaseAdmin.storage
    .from(AUDIT_REF_BUCKET)
    .createSignedUrl(storagePath, 120);

  return jsonResponse(
    {
      ok: true,
      reference: {
        ...insertedRef,
        download_url: signedData?.signedUrl ?? null,
        expires_in_seconds: signedData?.signedUrl ? 120 : null,
      },
    },
    201
  );
}
