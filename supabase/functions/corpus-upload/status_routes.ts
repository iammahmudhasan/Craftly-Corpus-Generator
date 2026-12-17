import { normalizeDeleteUploadIds, runBatchDeleteUploads } from './delete_handler.ts';
import { type RouteContext } from './route_context.ts';
import { parkTrashedStorageObjects, type SerialStorageTargetRow } from './serial_storage.ts';
import { createSupabaseQualityStatusAdapter, createSupabaseTrainingStatusAdapter, createSupabaseTrashAdapter } from './status_adapters.ts';
import { createSupabaseDeleteAdapter, createSupabaseSerialStorageAdapter, POST_MUTATION_ALIGNMENT_LIMIT, runBoundedStorageAlignment } from './storage_adapters.ts';
import { runBatchQualityStatusUpdate, runBatchTrainingStatusUpdate, runBatchTrashUploads } from './trash_handler.ts';
import { jsonResponse } from './upload_http.ts';

export async function handleTrashRestore(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse(
      {
        error:
          action === 'trash'
            ? 'Forbidden: admin access is required to move corpus archives to Trash.'
            : 'Forbidden: admin access is required to restore corpus archives from Trash.',
      },
      403
    );
  }
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyParams = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
  const isTrashing = action === 'trash';

  // When trashing, first vacate canonical `corpus_XXXXXX.zip` keys by parking
  // objects at `<uploaded_by>/.trashed_<batch_id>.zip` so compaction can reuse slots cleanly.
  if (isTrashing) {
    const parsedIds = normalizeDeleteUploadIds(uploadIds);
    if (!parsedIds.error && parsedIds.ids.length > 0) {
      const { data: parkTargets } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, batch_id, uploaded_by, corpus_seq, original_filename, storage_path, status, is_trashed')
        .in('id', parsedIds.ids)
        .eq('is_trashed', false);
      if (Array.isArray(parkTargets) && parkTargets.length > 0) {
        await parkTrashedStorageObjects(
          createSupabaseSerialStorageAdapter(supabaseAdmin),
          parkTargets as SerialStorageTargetRow[]
        );
      }
    }
  }

  const result = await runBatchTrashUploads(createSupabaseTrashAdapter(supabaseAdmin), {
    uploadIds,
    callerUserId: caller.userId,
    isAdmin: caller.isAdmin,
    isTrashed: isTrashing,
  });

  if (
    result.httpStatus === 200 &&
    'updatedCount' in result.body &&
    result.body.updatedCount > 0
  ) {
    try {
      // One small sequential pass keeps the request well inside the edge function's
      // wall-clock limit; later trash/delete calls or the admin alignment action
      // finish any remaining rows.
      const storageAlignment = await runBoundedStorageAlignment(supabaseAdmin, {
        limit: POST_MUTATION_ALIGNMENT_LIMIT,
        dryRun: false,
        includeTrashed: false,
      });
      return jsonResponse({ ...result.body, storageAlignment }, result.httpStatus);
    } catch (alignErr) {
      console.warn('[corpus-upload] Post-trash storage alignment deferred:', alignErr);
    }
  }

  return jsonResponse(result.body, result.httpStatus);
}

export async function handleTrainingStatus(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse(
      { error: 'Forbidden: admin access is required to manage the Training queue.' },
      403
    );
  }
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyParams = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const defaultStatus =
    action === 'send_to_training'
      ? 'in_training'
      : action === 'mark_completed'
        ? 'completed'
        : action === 'return_to_active'
          ? 'none'
          : undefined;
  const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
  const trainingStatus =
    bodyParams.trainingStatus ?? bodyParams.training_status ?? defaultStatus;

  const result = await runBatchTrainingStatusUpdate(
    createSupabaseTrainingStatusAdapter(supabaseAdmin),
    {
      uploadIds,
      callerUserId: caller.userId,
      isAdmin: caller.isAdmin,
      trainingStatus,
    }
  );
  return jsonResponse(result.body, result.httpStatus);
}

export async function handleQualityStatus(ctx: RouteContext): Promise<Response> {
  const { req, action, caller, supabaseAdmin } = ctx;
  if (req.method !== 'POST') {
    return jsonResponse({ code: 'method_not_allowed', allow: ['POST'] }, 405);
  }
  if (!caller.isAdmin) {
    return jsonResponse(
      { error: 'Forbidden: admin access is required to manage Quality Check.' },
      403
    );
  }
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyParams = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
  const moveToActive =
    typeof bodyParams.moveToActive === 'boolean'
      ? bodyParams.moveToActive
      : typeof bodyParams.move_to_active === 'boolean'
        ? bodyParams.move_to_active
        : undefined;

  const defaultInQualityQueue =
    action === 'send_to_quality_check'
      ? true
      : action === 'move_to_active'
        ? false
        : moveToActive !== undefined
          ? !moveToActive
          : undefined;

  const defaultQualityStatus =
    action === 'send_to_quality_check'
      ? 'in_quality_check'
      : action === 'mark_quality_passed'
        ? 'quality_passed'
        : action === 'mark_needs_fix'
          ? 'needs_fix'
          : undefined;

  const rawInQualityQueue =
    bodyParams.inQualityQueue ?? bodyParams.in_quality_queue ?? defaultInQualityQueue;
  const rawQualityStatus =
    bodyParams.qualityStatus ?? bodyParams.quality_status ?? defaultQualityStatus;
  const hasNotesField =
    Object.prototype.hasOwnProperty.call(bodyParams, 'qualityNotes') ||
    Object.prototype.hasOwnProperty.call(bodyParams, 'quality_notes') ||
    Object.prototype.hasOwnProperty.call(bodyParams, 'notes');
  const rawNotes =
    bodyParams.qualityNotes ?? bodyParams.quality_notes ?? bodyParams.notes ?? null;

  const result = await runBatchQualityStatusUpdate(
    createSupabaseQualityStatusAdapter(supabaseAdmin),
    {
      uploadIds,
      callerUserId: caller.userId,
      isAdmin: caller.isAdmin,
      inQualityQueue: rawInQualityQueue,
      qualityStatus: rawQualityStatus,
      qualityNotes: rawNotes,
      updateNotes: hasNotesField,
    }
  );
  return jsonResponse(result.body, result.httpStatus);
}

export async function handleDelete(ctx: RouteContext): Promise<Response> {
  const { req, caller, supabaseAdmin } = ctx;
  if (!caller.isAdmin) {
    return jsonResponse(
      { error: 'Forbidden: admin access is required to delete corpus archives.' },
      403
    );
  }
  let bodyParams: Record<string, unknown> = {};
  try {
    const text = (await req.text()).trim();
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        bodyParams = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const uploadIds = bodyParams.uploadIds ?? bodyParams.upload_ids;
  const result = await runBatchDeleteUploads(createSupabaseDeleteAdapter(supabaseAdmin), {
    uploadIds,
    callerUserId: caller.userId,
    isAdmin: caller.isAdmin,
  });

  if (
    result.httpStatus === 200 &&
    'dbDeletedCount' in result.body &&
    result.body.dbDeletedCount > 0
  ) {
    try {
      // One small sequential pass keeps the request well inside the edge function's
      // wall-clock limit; later trash/delete calls or the admin alignment action
      // finish any remaining rows.
      const storageAlignment = await runBoundedStorageAlignment(supabaseAdmin, {
        limit: POST_MUTATION_ALIGNMENT_LIMIT,
        dryRun: false,
        includeTrashed: false,
      });
      return jsonResponse({ ...result.body, storageAlignment }, result.httpStatus);
    } catch (alignErr) {
      console.warn('[corpus-upload] Post-delete storage alignment deferred:', alignErr);
    }
  }

  return jsonResponse(result.body, result.httpStatus);
}
