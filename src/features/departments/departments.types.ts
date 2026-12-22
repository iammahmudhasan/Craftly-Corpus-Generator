import type { DepartmentId } from '../../types/database';

/** A department, or the Intelligence team, which stands outside all of them. */
export type UnitKey = DepartmentId | 'intelligence';

export interface UnitLead {
  id: string;
  name: string;
  avatar_url: string | null;
  title: string;
}

export interface UnitOverview {
  key: UnitKey;
  members: number;
  leads: UnitLead[];
  /** Null for people who may not see the numbers. For a chief they are about their own side. */
  stats: { people: number; present: number; waiting: number; blockers: number } | null;
}

export interface JoinRequest {
  id: string;
  requester_id: string;
  name: string;
  avatar_url: string | null;
  from_department: DepartmentId | null;
  to_department: DepartmentId;
  reason: string;
  created_at: string;
  signed: boolean;
  /** Wants an internship next to the own position, not to move. */
  as_intern: boolean;
}

export interface DepartmentOverview {
  can_manage: boolean;
  my_unit: UnitKey | null;
  /** The department of an internship next to the own position (docs/decisions/0034). */
  intern_unit: UnitKey | null;
  can_intern: boolean;
  led_unit: UnitKey | null;
  my_request: Pick<JoinRequest, 'to_department' | 'reason' | 'created_at' | 'as_intern'> | null;
  units: UnitOverview[];
  requests: JoinRequest[];
  /** Members without a position; null unless the caller manages people. */
  unplaced: number | null;
}

/** The last 30 days of one member. */
export interface MemberActivity {
  today: 'present' | 'remote' | 'half_day' | null;
  active_days: number;
  uploads: number;
  accepted: number;
  waiting: number;
}

export interface UnitMember extends UnitLead {
  level: string;
  unit: string | null;
  branch: 'male' | 'female' | null;
  activity: MemberActivity | null;
}

export interface UnitPeoplePage {
  total: number;
  rows: UnitMember[];
}

export type ItemKind = 'projects' | 'blockers';

export interface DepartmentItem {
  id: string;
  resource_type: ItemKind;
  title: string;
  summary: string;
  status: string;
  owner_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface Handbook {
  department_id: DepartmentId;
  filename: string;
  storage_path: string;
  file_size_bytes: number;
  updated_at: string;
}
