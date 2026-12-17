import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_TRAINING_POLICY, PREVIEW_DEBOUNCE_MS } from './training.constants';
import { buildManifestDocument, manifestFilename, policyError } from './training.model';
import {
  createTrainingExport,
  fetchTrainingExportItems,
  listTrainingExports,
  previewTrainingSelection,
} from './training.service';
import type { TrainingExport, TrainingPolicy, TrainingSummary } from './training.types';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Policy being edited and its live preview (debounced). */
export function useTrainingPolicy() {
  const [policy, setPolicy] = useState<TrainingPolicy>(DEFAULT_TRAINING_POLICY);
  const [summary, setSummary] = useState<TrainingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const invalid = policyError(policy);

  useEffect(() => {
    if (invalid) return;
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      previewTrainingSelection(policy)
        .then((s) => {
          if (cancelled) return;
          setSummary(s);
          setError(null);
        })
        .catch((e) => !cancelled && setError(errText(e)))
        .finally(() => !cancelled && setLoading(false));
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [policy, invalid]);

  const reset = useCallback(() => setPolicy(DEFAULT_TRAINING_POLICY), []);
  return { policy, setPolicy, reset, summary, loading, error: invalid ?? error, invalid: Boolean(invalid) };
}

function saveJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Frozen exports: list, create and download the manifest file. */
export function useTrainingExports() {
  const [exports, setExports] = useState<TrainingExport[]>([]);
  const [creating, setCreating] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setExports(await listTrainingExports());
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = useCallback(
    async (name: string, policy: TrainingPolicy) => {
      setCreating(true);
      setError(null);
      try {
        await createTrainingExport(name, policy);
        await reload();
        return true;
      } catch (e) {
        setError(errText(e));
        return false;
      } finally {
        setCreating(false);
      }
    },
    [reload]
  );

  const download = useCallback(async (exp: TrainingExport) => {
    setDownloadingId(exp.id);
    setError(null);
    try {
      const items = await fetchTrainingExportItems(exp.id);
      saveJson(manifestFilename(exp), buildManifestDocument(exp, items));
    } catch (e) {
      setError(errText(e));
    } finally {
      setDownloadingId(null);
    }
  }, []);

  return { exports, creating, downloadingId, error, create, download, reload };
}
