import { useEffect, useRef, useState } from 'react';
import {
  applyUnitChatRealtimeEvent,
  mapChatUnits,
  readUnitChatCache,
  writeUnitChatCache,
  type ChatUnitDefinition,
  type UnitChatMessage,
} from '../../lib/workspaceChat';
import { startChangePoller } from '../../lib/changePoller';
import { isSupabaseConfigured } from '../../lib/supabase';
import type { UserProfile } from '../../types/database';
import {
  bumpUnitChatMessageRpc,
  fetchMyChatUnits,
  fetchUnitChatMessages,
  fetchUnitChatState,
  insertUnitChatMessage,
  markUnitChatSeen,
  subscribeUnitChatRealtime,
} from './chat.service';

interface UseChatSectionControllerParams {
  displayName: string;
  roleTitle: string;
  userId?: string | null;
  profile?: UserProfile | null;
  seenRpcName: string;
  bumpRpcName: string;
}

const NO_UNIT: ChatUnitDefinition = { unitKey: '', label: '', title: '', subtitle: '', commanderName: '', members: [], memberCount: 0 };

/** An open room asks for changes this often: rarely with a live connection, quickly without one. */
const POLL_LIVE_MS: [number, number] = [20_000, 30_000];
const POLL_ALONE_MS: [number, number] = [5_000, 8_000];
/** "Seen" is reported at most this often, however fast messages arrive. */
const SEEN_EVERY_MS = 10_000;

/** Controller hook managing hierarchical unit resolution, live message thread, and composer state. */
export function useChatSectionController({
  displayName,
  roleTitle,
  userId,
  profile,
  seenRpcName,
  bumpRpcName,
}: UseChatSectionControllerParams) {
  const [units, setUnits] = useState<ChatUnitDefinition[]>([]);
  const [unitsState, setUnitsState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<UnitChatMessage[]>([]);
  const [seenCounts, setSeenCounts] = useState<Record<string, number>>({});
  const [loadingThread, setLoadingThread] = useState<boolean>(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<UnitChatMessage | null>(null);
  const [bumpingId, setBumpingId] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured || !userId) {
      setUnitsState('ready');
      return;
    }
    let cancelled = false;
    setUnitsState('loading');
    fetchMyChatUnits().then(
      (rows) => {
        if (cancelled) return;
        setUnits(mapChatUnits(rows, userId));
        setUnitsState('ready');
      },
      () => !cancelled && setUnitsState('failed')
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const activeUnit = units.find((u) => u.unitKey === chosenKey) ?? units[0] ?? NO_UNIT;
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

  useEffect(() => {
    const unitKey = activeUnit.unitKey;
    const cached = readUnitChatCache(unitKey);
    setMessages(cached);
    setReplyingTo(null);
    setErrorNote(null);
    setSeenCounts({});

    if (!isSupabaseConfigured || !userId || !unitKey) {
      setLoadingThread(false);
      return;
    }

    let cancelled = false;
    setLoadingThread(cached.length === 0);
    let live = false;
    let seenTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSeenAt = 0;
    const reportSeen = () => {
      if (cancelled || seenTimer) return;
      seenTimer = setTimeout(() => {
        seenTimer = null;
        if (document.visibilityState !== 'visible') return;
        lastSeenAt = Date.now();
        markUnitChatSeen(unitKey, seenRpcName);
      }, Math.max(0, lastSeenAt + SEEN_EVERY_MS - Date.now()));
    };

    const loadMessages = async () => {
      try {
        const rows = await fetchUnitChatMessages(unitKey);
        if (cancelled || !rows) return;
        setMessages(rows);
        writeUnitChatCache(unitKey, rows);

        if (rows.some((m) => m.sender_id !== userId)) reportSeen();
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
          reportSeen();
        }
      },
      onLive: (next) => {
        live = next;
      },
    });
    // Messages sent while the phone slept, or while the live connection was down, arrive here.
    const stopPoller = startChangePoller({
      readMarker: async () => {
        const state = await fetchUnitChatState(unitKey);
        if (state && !cancelled) setSeenCounts(state.seen);
        return state?.marker ?? null;
      },
      onChange: () => void loadMessages(),
      minIntervalMs: POLL_LIVE_MS[0],
      maxIntervalMs: POLL_LIVE_MS[1],
      delayRange: () => (live ? POLL_LIVE_MS : POLL_ALONE_MS),
    });

    return () => {
      cancelled = true;
      if (seenTimer) clearTimeout(seenTimer);
      stopPoller();
      unsubscribe();
    };
  }, [activeUnit.unitKey, seenRpcName, userId]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeUnit.unitKey]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !activeUnit.unitKey) return;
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
    unitsState,
    activeUnit,
    selectUnit: setChosenKey,
    messages,
    seenCounts,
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
    handleSend,
    handleBumpMessage,
  };
}
