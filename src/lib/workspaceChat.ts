import { getDepartmentDefinition, normalizeDepartmentId } from './workspaceDepartments';

export const BOARD_UNIT_KEY = 'org:board';
/** The shared room from before positions existed; members leave it when they are placed. */
export const OLD_ROOM_UNIT_KEY = 'unit:executive_operations';

export interface ChatUnitMember {
  id: string;
  name: string;
  roleLabel: string;
  avatar_url?: string | null;
  isCurrentUser?: boolean;
}

export interface ChatUnitDefinition {
  unitKey: string;
  /** Short name for the tab. */
  label: string;
  title: string;
  subtitle: string;
  commanderName: string;
  members: ChatUnitMember[];
  memberCount: number;
}

/** A unit as `my_chat_units` returns it: members in rank order, the lead first. */
export interface ChatUnitRow {
  unit_key: string;
  /** Everyone in the unit; `members` lists the first 100. */
  count?: number;
  members: { id: string; name: string; title: string; avatar_url: string | null }[];
}

export interface UnitChatMessage {
  id: string;
  unit_key: string;
  unit_title: string;
  sender_id: string;
  sender_name: string;
  sender_avatar_url?: string | null;
  sender_role_title: string;
  body: string;
  reply_to_id: string | null;
  reply_preview: string | null;
  bump_count: number;
  bumped_by: string[];
  bumped_at: string | null;
  created_at: string;
  updated_at: string;
  /** A line of a group written by the database: "added Rafi". */
  is_event?: boolean;
  deleted_at?: string | null;
  /** An admin of the group took it away. */
  deleted_by?: string | null;
  /** Disappears then. */
  expires_at?: string | null;
}

export const CHAT_CACHE_PREFIX = 'craftly_unit_chat_v1_';
/** So many messages of a chat stay on the device, locked. The browser gives a site about five megabytes. */
const CHAT_KEPT = 80;

const LEAD_TITLES = /^(chairman|ceo|interim ceo|chief )/i;

/** Names the units the database gave this member (docs/decisions/0025). */
export function mapChatUnits(rows: ReadonlyArray<ChatUnitRow>, userId?: string | null): ChatUnitDefinition[] {
  return rows.map(({ unit_key: unitKey, members, count }) => {
    const lead = members[0] && LEAD_TITLES.test(members[0].title) ? members[0].name : null;
    const [, kind, department] = unitKey.split(':');
    const base = {
      unitKey,
      memberCount: count ?? members.length,
      members: members.map((m) => ({ id: m.id, name: m.name, roleLabel: m.title, avatar_url: m.avatar_url, isCurrentUser: m.id === userId })),
    };
    if (unitKey === BOARD_UNIT_KEY) {
      return { ...base, label: 'Board', title: lead ? `${lead}'s Unit` : 'Board', subtitle: 'Chairman, Vice Chairman, Board Directors and the CEOs.', commanderName: lead ?? 'the Board' };
    }
    if (kind === 'ceo') {
      return { ...base, label: 'CEO', title: lead ? `${lead}'s Unit` : "CEO's Unit", subtitle: 'The CEO and the chiefs who report to them.', commanderName: lead ?? 'the CEO' };
    }
    if (kind === 'dept') {
      const name = getDepartmentDefinition(normalizeDepartmentId(department)).label;
      return { ...base, label: name, title: lead ? `${lead}'s Unit` : name, subtitle: `${name}: the chief, the head and everyone who reports to them.`, commanderName: lead ?? `the ${name} chief` };
    }
    if (kind === 'interns') {
      const name = getDepartmentDefinition(normalizeDepartmentId(department)).label;
      return { ...base, label: `${name} interns`, title: `${name} interns`, subtitle: `The interns of ${name} and the people who guide them.`, commanderName: lead ?? `the ${name} chief` };
    }
    if (kind === 'unit') {
      const intelligence = department === 'intelligence';
      const name = intelligence ? 'Specialized Intelligence Team' : 'Specialized Security Team';
      return { ...base, label: intelligence ? 'Intelligence' : 'Security', title: name, subtitle: intelligence ? 'The Intelligence Team and the CEO it reports to.' : 'The Security Team of Operations and its chief.', commanderName: lead ?? (intelligence ? 'the CEO' : 'the Operations chief') };
    }
    if (kind === 'members') {
      return { ...base, label: 'Members', title: 'Members', subtitle: 'Members who are not in a department yet, with their CEO.', commanderName: lead ?? 'the CEO' };
    }
    return { ...base, label: 'Everyone', title: 'Everyone', subtitle: 'The shared room from before positions. It closes for you once you have a position.', commanderName: lead ?? 'the CEO' };
  });
}

export function applyUnitChatRealtimeEvent(
  current: UnitChatMessage[],
  payload: {
    eventType: 'INSERT' | 'UPDATE' | 'DELETE';
    newRow?: UnitChatMessage | null;
    oldRow?: { id?: string | null } | null;
  },
  activeUnitKey: string
): UnitChatMessage[] {
  if (payload.eventType === 'DELETE') {
    const delId = payload.oldRow?.id;
    if (!delId) return current;
    return current.filter((m) => m.id !== delId);
  }
  const incoming = payload.newRow;
  if (!incoming || incoming.unit_key !== activeUnitKey) return current;

  const without = current.filter((m) => m.id !== incoming.id);
  return [...without, incoming].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function readUnitChatCache(unitKey: string): UnitChatMessage[] {
  if (typeof window === 'undefined' || !unitKey) return [];
  try {
    const raw = window.localStorage.getItem(`${CHAT_CACHE_PREFIX}${unitKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as UnitChatMessage[]) : [];
  } catch {
    return [];
  }
}

export function writeUnitChatCache(unitKey: string, messages: UnitChatMessage[]): void {
  if (typeof window === 'undefined' || !unitKey) return;
  const name = `${CHAT_CACHE_PREFIX}${unitKey}`;
  const text = JSON.stringify(messages.slice(-CHAT_KEPT));
  try {
    window.localStorage.setItem(name, text);
  } catch {
    // Full: the messages of other chats make room. They are fetched again when somebody opens those.
    try {
      Object.keys(window.localStorage)
        .filter((key) => key.startsWith(CHAT_CACHE_PREFIX) && key.includes(':') && key !== name)
        .forEach((key) => window.localStorage.removeItem(key));
      window.localStorage.setItem(name, text);
    } catch {
      // Not kept: the chat is read from the server.
    }
  }
}
