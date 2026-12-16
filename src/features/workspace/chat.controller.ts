import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyUnitChatRealtimeEvent,
  getInitialChatUnitIndex,
  readUnitChatCache,
  resolveUserChatUnits,
  stepChatUnitIndex,
  writeUnitChatCache,
  type ChatTeamProfileRow,
  type UnitChatMessage,
} from '../../lib/workspaceChat';
import { resolveDepartmentAccess } from '../../lib/workspaceDepartments';
import { isSupabaseConfigured } from '../../lib/supabase';
import type { UserProfile } from '../../types/database';
import {
  bumpUnitChatMessageRpc,
  fetchChatTeamRoster,
  fetchUnitChatMessages,
  insertUnitChatMessage,
  markUnitChatSeen,
  subscribeUnitChatRealtime,
} from './chat.service';

interface UseChatSectionControllerParams {
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  isAdmin: boolean;
  profile?: UserProfile | null;
  seenRpcName: string;
  bumpRpcName: string;
}

/** Controller hook managing hierarchical unit resolution, live message thread, and composer state. */
export function useChatSectionController({
  displayName,
  roleTitle,
  userId,
  isAdmin,
  profile,
  seenRpcName,
  bumpRpcName,
}: UseChatSectionControllerParams) {
  const [teamProfiles, setTeamProfiles] = useState<ChatTeamProfileRow[]>([]);
  const [unitIndex, setUnitIndex] = useState<number>(() => getInitialChatUnitIndex());
  const [messages, setMessages] = useState<UnitChatMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState<boolean>(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<UnitChatMessage | null>(null);
  const [bumpingId, setBumpingId] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);

  const access = useMemo(
    () => resolveDepartmentAccess({ profile, isAdmin, displayName }),
    [profile, isAdmin, displayName]
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !userId) return;
    let cancelled = false;

    const loadTeamRoster = async () => {
      try {
        const rows = await fetchChatTeamRoster({
          isCeo: access.isCeo,
          isAdmin,
          assignedDepartment: access.assignedDepartment,
        });
        if (!cancelled && rows) setTeamProfiles(rows);
      } catch {
        // Fallback to unit hierarchy defaults
      }
    };

    void loadTeamRoster();
    return () => {
      cancelled = true;
    };
  }, [userId, isAdmin, access.isCeo, access.assignedDepartment]);

  const units = useMemo(
    () =>
      resolveUserChatUnits({
        userId,
        displayName,
        isAdmin,
        profile,
        teamProfiles,
      }),
    [userId, displayName, isAdmin, profile, teamProfiles]
  );

  const clampedUnitIndex = Math.min(unitIndex, Math.max(0, units.length - 1));
  const activeUnit = units[clampedUnitIndex] ?? units[0];
  // Latest open unit, read after awaits: the user may switch units while a send is in flight.
  const activeUnitKeyRef = useRef(activeUnit.unitKey);
  activeUnitKeyRef.current = activeUnit.unitKey;

  /** Apply a saved row to its own unit: the visible thread if still open, else only its cache. */
  const applySavedRowToUnit = (
    unitKey: string,
    eventType: 'INSERT' | 'UPDATE',
    row: UnitChatMessage
  ) => {
    if (activeUnitKeyRef.current === unitKey) {
      setMessages((prev) => {
        const next = applyUnitChatRealtimeEvent(prev, { eventType, newRow: row }, unitKey);
        writeUnitChatCache(unitKey, next);
        return next;
      });
      return;
    }
    const cachedNext = applyUnitChatRealtimeEvent(
      readUnitChatCache(unitKey),
      { eventType, newRow: row },
      unitKey
    );
    writeUnitChatCache(unitKey, cachedNext);
  };
  const canStepUp = clampedUnitIndex > 0;
  const canStepDown = clampedUnitIndex < units.length - 1;

  useEffect(() => {
    const unitKey = activeUnit.unitKey;
    const cached = readUnitChatCache(unitKey);
    setMessages(cached);
    setReplyingTo(null);
    setErrorNote(null);

    if (!isSupabaseConfigured || !userId) {
      setLoadingThread(false);
      return;
    }

    let cancelled = false;
    setLoadingThread(cached.length === 0);

    const loadMessages = async () => {
      try {
        const rows = await fetchUnitChatMessages(unitKey);
        if (cancelled || !rows) return;
        setMessages(rows);
        writeUnitChatCache(unitKey, rows);

        const hasUnseenIncoming = rows.some(
          (m) => m.sender_id !== userId && !(m.seen_by ?? []).includes(userId)
        );
        if (hasUnseenIncoming) markUnitChatSeen(unitKey, seenRpcName);
      } catch {
        // Retain cached thread
      } finally {
        if (!cancelled) setLoadingThread(false);
      }
    };

    void loadMessages();

    const unsubscribe = subscribeUnitChatRealtime({
      unitKey,
      onDelta: (eventType, incomingNew, oldRow) => {
        setMessages((prev) => {
          const next = applyUnitChatRealtimeEvent(
            prev,
            { eventType, newRow: incomingNew, oldRow },
            unitKey
          );
          writeUnitChatCache(unitKey, next);
          return next;
        });
        if (eventType === 'INSERT' && incomingNew && incomingNew.sender_id !== userId) {
          markUnitChatSeen(unitKey, seenRpcName);
        }
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeUnit.unitKey, seenRpcName, userId]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeUnit.unitKey]);

  const handleStepUnit = (direction: 'up' | 'down') => {
    setUnitIndex((prev) => stepChatUnitIndex(prev, direction, units.length));
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setErrorNote(null);
    setSending(true);

    const nowIso = new Date().toISOString();
    const localId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `msg-${Date.now()}`;

    const optimistic: UnitChatMessage = {
      id: localId,
      unit_key: activeUnit.unitKey,
      unit_title: activeUnit.title,
      sender_id: userId || 'local-user',
      sender_name: displayName,
      sender_avatar_url: profile?.avatar_url ?? null,
      sender_role_title: roleTitle,
      body: text,
      reply_to_id: replyingTo?.id ?? null,
      reply_preview: replyingTo ? replyingTo.body.slice(0, 140) : null,
      bump_count: 0,
      bumped_by: [],
      seen_by: userId ? [userId] : [],
      bumped_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      const saved = await insertUnitChatMessage({ optimistic, userId });
      applySavedRowToUnit(optimistic.unit_key, 'INSERT', saved);
      setDraft('');
      setReplyingTo(null);
    } catch (err) {
      setErrorNote(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleBumpMessage = async (msg: UnitChatMessage) => {
    if (bumpingId) return;
    setBumpingId(msg.id);
    try {
      if (isSupabaseConfigured && userId) {
        const updated = await bumpUnitChatMessageRpc(msg.id, bumpRpcName);
        if (updated) {
          applySavedRowToUnit(msg.unit_key, 'UPDATE', updated);
          return;
        }
      }

      const nowIso = new Date().toISOString();
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                bump_count: m.bump_count + 1,
                bumped_at: nowIso,
                updated_at: nowIso,
              }
            : m
        );
        writeUnitChatCache(activeUnit.unitKey, next);
        return next;
      });
    } finally {
      setBumpingId(null);
    }
  };

  return {
    units,
    activeUnit,
    canStepUp,
    canStepDown,
    messages,
    loadingThread,
    draft,
    setDraft,
    sending,
    replyingTo,
    setReplyingTo,
    bumpingId,
    errorNote,
    threadEndRef,
    composerInputRef,
    handleStepUnit,
    handleSend,
    handleBumpMessage,
  };
}
