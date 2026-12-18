import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { validateTaskFile } from './tasks.model';
import { fetchMyCodingTasks, uploadCodingTask } from './tasks.service';
import type { MyCodingTasksResponse } from './tasks.types';

export interface TaskUploadNote {
  ok: boolean;
  text: string;
}

export function useMyCodingTasks() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [data, setData] = useState<MyCodingTasksResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notes, setNotes] = useState<TaskUploadNote[]>([]);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      setData(await fetchMyCodingTasks());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your coding tasks.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const uploadFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      setUploading(true);
      const next: TaskUploadNote[] = [];
      for (const file of list) {
        const invalid = validateTaskFile(file);
        if (invalid) {
          next.push({ ok: false, text: `${file.name}: ${invalid}` });
          continue;
        }
        try {
          const result = await uploadCodingTask(file);
          next.push({ ok: result.ok, text: `${file.name}: ${result.message}` });
        } catch (e) {
          next.push({ ok: false, text: `${file.name}: ${e instanceof Error ? e.message : 'upload failed'}` });
        }
      }
      setNotes(next);
      setUploading(false);
      await refresh();
    },
    [refresh]
  );

  return { userId, data, loading, error, uploading, notes, refresh, uploadFiles, clearNotes: () => setNotes([]) };
}
