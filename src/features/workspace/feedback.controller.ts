import { useEffect, useMemo, useState } from 'react';
import {
  applyFeedbackRealtimeEvent,
  getFeedbackKindMeta,
  isCliBugReport,
  readFeedbackCache,
  sortFeedbackNewestFirst,
  validateFeedbackDraft,
  writeFeedbackCache,
  type FeedbackKind,
  type FeedbackPriority,
  type FeedbackStatus,
  type WorkspaceFeedbackItem,
} from '../../lib/workspaceFeedback';
import { normalizeDepartmentId, resolveDepartmentAccess } from '../../lib/workspaceDepartments';
import { isSupabaseConfigured } from '../../lib/supabase';
import type { UserProfile } from '../../types/database';
import {
  deleteWorkspaceFeedbackRow,
  fetchWorkspaceFeedbackRows,
  insertWorkspaceFeedbackRow,
  subscribeWorkspaceFeedbackRealtime,
  updateWorkspaceFeedbackRow,
} from './feedback.service';

interface UseFeedbackSectionControllerParams {
  isAdmin: boolean;
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  profile?: UserProfile | null;
  realtimeChannel: string;
  realtimeEventType: 'postgres_changes';
}

/** Controller hook managing feedback board listing, creation, admin triage, and deletion. */
export function useFeedbackSectionController({
  isAdmin,
  displayName,
  roleTitle,
  userId,
  profile,
  realtimeChannel,
  realtimeEventType,
}: UseFeedbackSectionControllerParams) {
  const access = useMemo(
    () => resolveDepartmentAccess({ profile, isAdmin, displayName }),
    [profile, isAdmin, displayName]
  );
  const canTriage = isAdmin || access.isCeo;

  const [items, setItems] = useState<WorkspaceFeedbackItem[]>(() => readFeedbackCache());
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [activeKind, setActiveKind] = useState<FeedbackKind>('bug_report');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'cli'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftPriority, setDraftPriority] = useState<FeedbackPriority>('medium');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [adminNoteDraft, setAdminNoteDraft] = useState('');
  const [tableUnavailable, setTableUnavailable] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !userId) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetchWorkspaceFeedbackRows();
        if (cancelled) return;
        if (res.tableMissing) {
          setTableUnavailable(true);
          return;
        }
        if (res.rows) {
          const sorted = sortFeedbackNewestFirst(res.rows);
          setItems(sorted);
          writeFeedbackCache(sorted);
          setTableUnavailable(false);
        }
      } catch {
        // Retain cached view on transient network error
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    const unsubscribe = subscribeWorkspaceFeedbackRealtime(
      realtimeChannel,
      realtimeEventType,
      (eventType, newRow, oldRow) => {
        setItems((prev) => {
          const next = applyFeedbackRealtimeEvent(prev, { eventType, newRow, oldRow });
          writeFeedbackCache(next);
          return next;
        });
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [realtimeChannel, realtimeEventType, userId]);

  const kindMeta = useMemo(() => getFeedbackKindMeta(activeKind), [activeKind]);
  const cliBugCount = useMemo(
    () => items.filter((item) => isCliBugReport(item)).length,
    [items]
  );
  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        if (item.kind !== activeKind) return false;
        if (activeKind === 'bug_report' && sourceFilter === 'cli') {
          return isCliBugReport(item);
        }
        return true;
      }),
    [items, activeKind, sourceFilter]
  );
  const selectedItem = useMemo(
    () => filteredItems.find((item) => item.id === selectedId) ?? null,
    [filteredItems, selectedId]
  );

  useEffect(() => {
    setAdminNoteDraft(selectedItem?.admin_note || '');
  }, [selectedItem?.id, selectedItem?.admin_note]);

  const handleSwitchKind = (kind: FeedbackKind) => {
    setActiveKind(kind);
    if (kind !== 'bug_report') setSourceFilter('all');
    setSelectedId(null);
    setIsCreating(false);
    setFeedbackError(null);
  };

  const handleOpenCreate = () => {
    setIsCreating(true);
    setSelectedId(null);
    setDraftTitle('');
    setDraftDescription('');
    setDraftPriority('medium');
    setFeedbackError(null);
  };

  const handleSelectItem = (itemId: string) => {
    setIsCreating(false);
    setSelectedId(itemId);
    setFeedbackError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const validation = validateFeedbackDraft({
      title: draftTitle,
      description: draftDescription,
    });
    if (!validation.ok) {
      setFeedbackError(validation.error);
      return;
    }

    setSubmitting(true);
    setFeedbackError(null);

    const nowIso = new Date().toISOString();
    const departmentId = normalizeDepartmentId(profile?.department);
    const localId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `fb-${Date.now()}`;

    const optimisticRecord: WorkspaceFeedbackItem = {
      id: localId,
      kind: activeKind,
      title: validation.title,
      description: validation.description,
      priority: draftPriority,
      status: 'open',
      admin_note: null,
      department_id: departmentId,
      submitted_by: userId || 'local-user',
      submitter_name: displayName,
      submitter_role_title: roleTitle,
      reviewed_by: null,
      reviewed_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      let persisted = optimisticRecord;
      if (isSupabaseConfigured && userId && !tableUnavailable) {
        const res = await insertWorkspaceFeedbackRow({
          kind: activeKind,
          title: validation.title,
          description: validation.description,
          priority: draftPriority,
          departmentId,
          userId,
          displayName,
          roleTitle,
        });
        if (res.tableMissing) setTableUnavailable(true);
        else if (res.row) persisted = res.row;
      }

      setItems((prev) => {
        const next = applyFeedbackRealtimeEvent(prev, {
          eventType: 'INSERT',
          newRow: persisted,
        });
        writeFeedbackCache(next);
        return next;
      });
      setDraftTitle('');
      setDraftDescription('');
      setIsCreating(false);
      setSelectedId(persisted.id);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to submit feedback right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (
    targetItem: WorkspaceFeedbackItem,
    nextStatus: FeedbackStatus,
    nextNote?: string
  ) => {
    if (!canTriage || updatingStatus) return;
    setUpdatingStatus(true);
    setFeedbackError(null);

    const resolvedNote =
      typeof nextNote === 'string' ? nextNote.trim() || null : targetItem.admin_note;
    const nowIso = new Date().toISOString();

    try {
      let updatedRecord: WorkspaceFeedbackItem = {
        ...targetItem,
        status: nextStatus,
        admin_note: resolvedNote,
        reviewed_by: userId || targetItem.reviewed_by,
        reviewed_at: nowIso,
        updated_at: nowIso,
      };

      if (isSupabaseConfigured && userId && !tableUnavailable) {
        const res = await updateWorkspaceFeedbackRow({
          itemId: targetItem.id,
          nextStatus,
          resolvedNote,
          reviewerId: userId,
          nowIso,
        });
        if (res.tableMissing) setTableUnavailable(true);
        else if (res.row) updatedRecord = res.row;
      }

      setItems((prev) => {
        const next = applyFeedbackRealtimeEvent(prev, {
          eventType: 'UPDATE',
          newRow: updatedRecord,
        });
        writeFeedbackCache(next);
        return next;
      });
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to update feedback status.'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleDeleteItem = async (targetItem: WorkspaceFeedbackItem) => {
    const canDelete =
      canTriage ||
      (Boolean(userId && targetItem.submitted_by === userId) &&
        targetItem.status === 'open');
    if (!canDelete || updatingStatus) return;

    setUpdatingStatus(true);
    setFeedbackError(null);
    try {
      if (isSupabaseConfigured && userId && !tableUnavailable) {
        await deleteWorkspaceFeedbackRow(targetItem.id);
      }

      setItems((prev) => {
        const next = applyFeedbackRealtimeEvent(prev, {
          eventType: 'DELETE',
          oldRow: { id: targetItem.id },
        });
        writeFeedbackCache(next);
        return next;
      });
      setSelectedId(null);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to delete feedback item.'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const canDeleteSelected =
    Boolean(selectedItem) &&
    (canTriage ||
      (Boolean(userId && selectedItem?.submitted_by === userId) &&
        selectedItem?.status === 'open'));

  return {
    canTriage,
    loading,
    activeKind,
    sourceFilter,
    setSourceFilter,
    cliBugCount,
    isCreating,
    setIsCreating,
    draftTitle,
    setDraftTitle,
    draftDescription,
    setDraftDescription,
    draftPriority,
    setDraftPriority,
    submitting,
    feedbackError,
    setFeedbackError,
    updatingStatus,
    adminNoteDraft,
    setAdminNoteDraft,
    kindMeta,
    filteredItems,
    selectedItem,
    canDeleteSelected,
    handleSwitchKind,
    handleOpenCreate,
    handleSelectItem,
    handleSubmit,
    handleUpdateStatus,
    handleDeleteItem,
  };
}
