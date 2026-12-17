import { type DeleteTargetRow } from './delete_handler.ts';
import { finalizeSerialStorageObject } from './serial_storage.ts';
import { createSupabaseSerialStorageAdapter } from './storage_adapters.ts';
import { type QualityStatusHandlerAdapter, type QualityStatusTargetRow, type QualityStatusValue, type TrainingStatusHandlerAdapter, type TrainingStatusTargetRow, type TrainingStatusValue, type TrashHandlerAdapter } from './trash_handler.ts';

export function createSupabaseTrashAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): TrashHandlerAdapter {
  return {
    async fetchTargetUploads(uploadIds: string[]): Promise<DeleteTargetRow[]> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, uploaded_by, storage_path, original_filename')
        .in('id', uploadIds);
      if (error) {
        throw new Error(error.message || 'Failed to query target uploads');
      }
      return (data ?? []) as DeleteTargetRow[];
    },
    async updateTrashState(uploadIds: string[], actorId: string, isTrashed: boolean) {
      const { data, error } = await supabaseAdmin.rpc('trash_corpus_uploads_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
        p_is_trashed: isTrashed,
      });
      if (error) {
        throw new Error(error.message || 'Database trash update RPC failed');
      }
      const res = (data ?? {}) as {
        updated_ids?: string[];
        updated_count?: number;
        index_batches_updated_count?: number;
      };
      return {
        updatedIds: Array.isArray(res.updated_ids) ? res.updated_ids : [],
        updatedCount: Number(res.updated_count || 0),
        indexBatchesUpdatedCount: Number(res.index_batches_updated_count || 0),
      };
    },
  };
}

export function createSupabaseTrainingStatusAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): TrainingStatusHandlerAdapter {
  return {
    async fetchTargetUploads(uploadIds: string[]): Promise<TrainingStatusTargetRow[]> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select('id, uploaded_by, storage_path, original_filename, status, is_trashed, training_status')
        .in('id', uploadIds);
      if (error) {
        throw new Error(error.message || 'Failed to query target uploads');
      }
      return (data ?? []) as TrainingStatusTargetRow[];
    },
    async updateTrainingStatus(
      uploadIds: string[],
      actorId: string,
      trainingStatus: TrainingStatusValue
    ) {
      const { data, error } = await supabaseAdmin.rpc('set_corpus_training_status_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
        p_training_status: trainingStatus,
      });
      if (error) {
        throw new Error(error.message || 'Database training status update RPC failed');
      }
      const res = (data ?? {}) as {
        updated_ids?: string[];
        updated_count?: number;
      };
      return {
        updatedIds: Array.isArray(res.updated_ids) ? res.updated_ids : [],
        updatedCount: Number(res.updated_count || 0),
      };
    },
  };
}

export function createSupabaseQualityStatusAdapter(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any
): QualityStatusHandlerAdapter {
  return {
    async fetchTargetUploads(uploadIds: string[]): Promise<QualityStatusTargetRow[]> {
      const { data, error } = await supabaseAdmin
        .from('corpus_uploads')
        .select(
          'id, uploaded_by, storage_path, original_filename, status, is_trashed, in_quality_queue, quality_status, training_status'
        )
        .in('id', uploadIds);
      if (error) {
        throw new Error(error.message || 'Failed to query target uploads');
      }
      return (data ?? []) as QualityStatusTargetRow[];
    },
    async updateQualityStatus({
      uploadIds,
      actorId,
      inQualityQueue,
      qualityStatus,
      qualityNotes,
      updateNotes,
    }: {
      uploadIds: string[];
      actorId: string;
      inQualityQueue: boolean | null;
      qualityStatus: QualityStatusValue | null;
      qualityNotes: string | null;
      updateNotes: boolean;
    }) {
      const { data, error } = await supabaseAdmin.rpc('set_corpus_quality_status_batch', {
        p_upload_ids: uploadIds,
        p_actor_id: actorId,
        p_in_quality_queue: inQualityQueue,
        p_quality_status: qualityStatus,
        p_quality_notes: qualityNotes,
        p_update_notes: updateNotes,
      });
      if (error) {
        throw new Error(error.message || 'Database quality status update RPC failed');
      }
      const res = (data ?? {}) as {
        updated_ids?: string[];
        updated_count?: number;
      };
      return {
        updatedIds: Array.isArray(res.updated_ids) ? res.updated_ids : [],
        updatedCount: Number(res.updated_count || 0),
      };
    },
  };
}

/** Renames a recovered upload to its serial file name (staged-upload recovery). */
// deno-lint-ignore no-explicit-any
export function finalizeForRecovery(supabaseAdmin: any) {
  return async (uploadId: string) => {
    const r = await finalizeSerialStorageObject(createSupabaseSerialStorageAdapter(supabaseAdmin), uploadId);
    return { ok: r.ok, corpus_seq: r.corpus_seq, error: r.error };
  };
}
