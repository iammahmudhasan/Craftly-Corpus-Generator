import type { DepartmentId, UserProfile } from '../types/database';
import {
  getDepartmentDefinition,
  normalizeDepartmentId,
  resolveDepartmentAccess,
} from './workspaceDepartments';

export const CHAIRMAN_UNIT_KEY = 'unit:chairman_wasif';
export const EXECUTIVE_OPS_UNIT_KEY = 'unit:executive_operations';

export type ChatUnitLevel = 'superior' | 'own';

export interface ChatUnitMember {
  id: string;
  name: string;
  roleLabel: string;
  avatar_url?: string | null;
  isCurrentUser?: boolean;
}

export interface ChatUnitDefinition {
  unitKey: string;
  level: ChatUnitLevel;
  title: string;
  subtitle: string;
  commanderName: string;
  members: ChatUnitMember[];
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
  seen_by: string[];
  bumped_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatTeamProfileRow {
  id: string;
  full_name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
  role?: string | null;
  department?: string | null;
  position_title?: string | null;
  is_ceo?: boolean | null;
  reports_to?: string | null;
}

export const CHAT_CACHE_PREFIX = 'craftly_unit_chat_v1_';

export function buildUnitMembersSummaryText(members: ReadonlyArray<ChatUnitMember>): string {
  const names = members.map((m) =>
    m.roleLabel && m.roleLabel.trim().toLowerCase() !== m.name.trim().toLowerCase()
      ? `${m.name} (${m.roleLabel})`
      : m.name
  );
  if (names.length <= 7) {
    return names.join(', ');
  }
  const head = names.slice(0, 6).join(', ');
  return `${head}, +${names.length - 6} more`;
}

export function resolveUserChatUnits(options: {
  userId?: string | null;
  displayName: string;
  isAdmin: boolean;
  profile?: Partial<UserProfile> | null;
  teamProfiles?: ReadonlyArray<ChatTeamProfileRow>;
}): ChatUnitDefinition[] {
  const currentName = options.displayName.trim() || 'Member';
  const currentUid = options.userId || 'current-user';
  const access = resolveDepartmentAccess({
    profile: options.profile,
    isAdmin: options.isAdmin,
    displayName: currentName,
  });

  const allProfiles = (options.teamProfiles ?? []).filter((p) => Boolean(p && p.id));

  if (access.isCeo) {
    const wasifProfile = allProfiles.find((p) =>
      String(p.full_name || '').toLowerCase().includes('wasif')
    );
    const mahmudProfile = allProfiles.find((p) =>
      String(p.full_name || '').toLowerCase().includes('mahmud')
    );
    const isSignedInChairman =
      access.positionTitle.toLowerCase().includes('chairman') ||
      currentName.toLowerCase().includes('wasif');

    const chairmanId = isSignedInChairman
      ? currentUid
      : wasifProfile?.id || 'exec-chairman-wasif';
    const chairmanName = isSignedInChairman
      ? currentName
      : wasifProfile?.full_name?.trim() || 'Wasif Abdullah Musa';
    const ceoUserId = !isSignedInChairman
      ? currentUid
      : mahmudProfile?.id || 'exec-male-ceo';
    const ceoUserName = !isSignedInChairman
      ? currentName
      : mahmudProfile?.full_name?.trim() || 'Mahmud Hasan';

    // 1. Default Superior Unit: Chairman Wasif Abdullah Musa's Unit
    const superiorUnit: ChatUnitDefinition = {
      unitKey: CHAIRMAN_UNIT_KEY,
      level: 'superior',
      title: `${chairmanName}'s Unit`,
      subtitle: 'Up: your unit commander, you, and leadership peers reporting directly to them.',
      commanderName: chairmanName,
      members: [
        {
          id: chairmanId,
          name: chairmanName,
          roleLabel: 'Chairman',
          avatar_url: isSignedInChairman
            ? options.profile?.avatar_url ?? null
            : wasifProfile?.avatar_url ?? null,
          isCurrentUser: isSignedInChairman,
        },
        {
          id: 'exec-vice-chairman',
          name: 'Vice Chairman',
          roleLabel: 'Vice Chairman',
        },
        {
          id: 'exec-md',
          name: 'Managing Director',
          roleLabel: 'Managing Director',
        },
        {
          id: ceoUserId,
          name: ceoUserName,
          roleLabel: 'Male CEO',
          avatar_url: !isSignedInChairman
            ? options.profile?.avatar_url ?? null
            : mahmudProfile?.avatar_url ?? null,
          isCurrentUser: !isSignedInChairman,
        },
        {
          id: 'exec-female-ceo',
          name: 'Female CEO',
          roleLabel: 'Female CEO',
        },
      ],
    };

    // 2. Own Unit (switched via Down Arrow): CEO's Own Unit with people reporting under them
    const isExecutiveChairman = (p: ChatTeamProfileRow) =>
      p.id === chairmanId ||
      String(p.full_name || '').toLowerCase().includes('wasif') ||
      String(p.position_title || '').toLowerCase().includes('chairman');

    const directReports = allProfiles
      .filter((p) => p.id !== ceoUserId && !isExecutiveChairman(p))
      .map<ChatUnitMember>((p) => ({
        id: p.id,
        name: p.full_name?.trim() || p.email?.split('@')[0] || 'Member',
        roleLabel:
          p.position_title?.trim() ||
          (String(p.role || '').toLowerCase() === 'admin' ? 'Department Lead' : 'Contributor'),
        avatar_url: p.avatar_url ?? null,
      }));

    const ownCommanderTitle = !isSignedInChairman
      ? access.positionTitle
      : mahmudProfile?.position_title?.trim() || 'Interim CEO';

    const ownMembers: ChatUnitMember[] = [
      {
        id: ceoUserId,
        name: ceoUserName,
        roleLabel: ownCommanderTitle,
        avatar_url: !isSignedInChairman
          ? options.profile?.avatar_url ?? null
          : mahmudProfile?.avatar_url ?? null,
        isCurrentUser: !isSignedInChairman,
      },
      ...(directReports.length > 0
        ? directReports
        : [
            { id: 'ops-member-1', name: 'Towfiq Ahmed Bhuiyan', roleLabel: 'Contributor' },
            { id: 'ops-member-2', name: 'Al Walee Taseen', roleLabel: 'Contributor' },
            { id: 'ops-member-3', name: 'Soumyajit', roleLabel: 'Contributor' },
            { id: 'ops-member-4', name: 'MAHMUDUL HASAN', roleLabel: 'Contributor' },
          ]),
    ];

    const ownUnit: ChatUnitDefinition = {
      unitKey: EXECUTIVE_OPS_UNIT_KEY,
      level: 'own',
      title: `${ceoUserName}'s Unit`,
      subtitle: 'Down: your own unit and the people who report directly to you.',
      commanderName: ceoUserName,
      members: ownMembers,
    };

    return [superiorUnit, ownUnit];
  }

  // Non-CEO member or department lead:
  // Superior Unit defaults to commander unit (Interim CEO / Dept Commander), Down Arrow switches to Own Unit
  const assignedDept: DepartmentId = access.assignedDepartment;
  const deptDef = getDepartmentDefinition(assignedDept);
  const ceoProfile =
    allProfiles.find((p) => Boolean(p.is_ceo)) ??
    allProfiles.find((p) => String(p.full_name || '').toLowerCase().includes('mahmud'));

  const superiorCommanderName = ceoProfile?.full_name?.trim() || 'Mahmud Hasan';
  const deptPeers = allProfiles
    .filter(
      (p) =>
        p.id !== currentUid &&
        p.id !== ceoProfile?.id &&
        normalizeDepartmentId(p.department) === assignedDept
    )
    .map<ChatUnitMember>((p) => ({
      id: p.id,
      name: p.full_name?.trim() || p.email?.split('@')[0] || 'Member',
      roleLabel: p.position_title?.trim() || 'Contributor',
      avatar_url: p.avatar_url ?? null,
    }));

  const superiorUnit: ChatUnitDefinition = {
    unitKey:
      assignedDept === 'operations' ? EXECUTIVE_OPS_UNIT_KEY : `unit:dept_${assignedDept}`,
    level: 'superior',
    title: `${superiorCommanderName}'s Unit`,
    subtitle: 'Up: your unit commander, you, and the people who report directly to them.',
    commanderName: superiorCommanderName,
    members: [
      {
        id: ceoProfile?.id || 'unit-commander',
        name: superiorCommanderName,
        roleLabel: ceoProfile?.position_title?.trim() || 'Interim CEO',
        avatar_url: ceoProfile?.avatar_url ?? null,
      },
      {
        id: currentUid,
        name: currentName,
        roleLabel: access.positionTitle,
        avatar_url: options.profile?.avatar_url ?? null,
        isCurrentUser: true,
      },
      ...deptPeers,
    ],
  };

  const directReports = allProfiles
    .filter((p) => p.id !== currentUid && p.reports_to === currentUid)
    .map<ChatUnitMember>((p) => ({
      id: p.id,
      name: p.full_name?.trim() || p.email?.split('@')[0] || 'Member',
      roleLabel: p.position_title?.trim() || 'Contributor',
      avatar_url: p.avatar_url ?? null,
    }));

  const ownUnit: ChatUnitDefinition = {
    unitKey: `unit:owner:${currentUid}`,
    level: 'own',
    title: `${currentName}'s Unit`,
    subtitle: `Down: your own ${deptDef.label} unit and direct reports.`,
    commanderName: currentName,
    members: [
      {
        id: currentUid,
        name: currentName,
        roleLabel: access.positionTitle,
        avatar_url: options.profile?.avatar_url ?? null,
        isCurrentUser: true,
      },
      ...directReports,
    ],
  };

  return [superiorUnit, ownUnit];
}

export function getInitialChatUnitIndex(): number {
  return 0;
}

export function stepChatUnitIndex(
  currentIndex: number,
  direction: 'up' | 'down',
  totalUnits: number
): number {
  if (totalUnits <= 1) return 0;
  if (direction === 'down') {
    return Math.min(totalUnits - 1, currentIndex + 1);
  }
  return Math.max(0, currentIndex - 1);
}

export function formatChatTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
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
  try {
    window.localStorage.setItem(
      `${CHAT_CACHE_PREFIX}${unitKey}`,
      JSON.stringify(messages.slice(-150))
    );
  } catch {
    // Ignore quota errors
  }
}
