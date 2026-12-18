import { useCallback, useEffect, useState } from 'react';
import { ADMIN_TASK_FILTERS } from './tasksAdmin.constants';
import { draftNote, reviewProblem, suggestedVerdict } from './tasksAdmin.model';
import { fetchAdminTaskList, fetchTaskPackage, submitTaskReview } from './tasksAdmin.service';
import type { AdminTaskFilter, AdminTaskList, CodingTaskVerdict, ReviewChecklist, TaskPackageView } from './tasksAdmin.types';

export function useCodingTaskAdmin(refreshKey = 0) {
  const [filter, setFilter] = useState<AdminTaskFilter>('queue');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<AdminTaskList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const f = ADMIN_TASK_FILTERS.find((x) => x.id === filter);
    setLoading(true);
    setError(null);
    try {
      setData(await fetchAdminTaskList({ status: f?.status, review: f?.review, q: query }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load coding tasks.');
    } finally {
      setLoading(false);
    }
  }, [filter, query]);

  useEffect(() => {
    const t = setTimeout(() => void refresh(), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [refresh, query, refreshKey]);

  return { filter, setFilter, query, setQuery, data, loading, error, refresh };
}

export function useCodingTaskReview(taskId: string | null, onSaved: () => void) {
  const [view, setView] = useState<TaskPackageView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<ReviewChecklist>({});
  const [verdict, setVerdict] = useState<CodingTaskVerdict | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setView(null);
    setChecklist({});
    setVerdict(null);
    setNote('');
    setSaveError(null);
    if (!taskId) return;
    let live = true;
    setLoading(true);
    setError(null);
    fetchTaskPackage(taskId)
      .then((v) => live && setView(v))
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not open the package.'))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [taskId]);

  const answer = useCallback(
    (key: string, value: boolean) => {
      const next = { ...checklist, [key]: checklist[key] === value ? undefined : value };
      setChecklist(next);
      const suggested = suggestedVerdict(next);
      if (suggested && verdict !== 'rejected') setVerdict(suggested);
      if (note.trim() === '' || note === draftNote(checklist)) setNote(draftNote(next));
    },
    [checklist, verdict, note]
  );

  const save = useCallback(async () => {
    if (!taskId) return false;
    const problem = reviewProblem(verdict, note);
    if (problem) {
      setSaveError(problem);
      return false;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await submitTaskReview({ taskId, verdict: verdict!, checklist, note });
      onSaved();
      return true;
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save the review.');
      return false;
    } finally {
      setSaving(false);
    }
  }, [taskId, verdict, note, checklist, onSaved]);

  return { view, loading, error, checklist, answer, verdict, setVerdict, note, setNote, saving, saveError, save };
}
