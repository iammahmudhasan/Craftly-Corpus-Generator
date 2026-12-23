import type { DepartmentId } from '../../types/database';
import type { OrgBranch } from '../people';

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

/** A team inside a department that can be asked for by name. */
export type TeamKey = 'security';

export interface Decider {
  name: string;
  title: string;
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
  /** Null when they were not asked for it (requests from before docs/decisions/0044). */
  branch: OrgBranch | null;
  team: TeamKey | null;
  /** The present position of somebody who already has one. */
  title: string | null;
  /** False for the Head of Security Team, who only sees who asks for the team. */
  can_decide: boolean;
  /** The chief and the head it went to; empty means a CEO decides. */
  decided_by: Decider[];
}

export interface JoinWish {
  department: DepartmentId;
  team: TeamKey | null;
  branch: OrgBranch | null;
  reason: string;
  asIntern: boolean;
}

export interface DepartmentOverview {
  can_manage: boolean;
  my_unit: UnitKey | null;
  /** The department of an internship next to the own position (docs/decisions/0034). */
  intern_unit: UnitKey | null;
  can_intern: boolean;
  led_unit: UnitKey | null;
  my_branch: OrgBranch | null;
  my_team: TeamKey | 'intelligence' | null;
  my_request: Pick<JoinRequest, 'to_department' | 'reason' | 'created_at' | 'as_intern' | 'team' | 'decided_by'> | null;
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
  /** The own working position, for a chief or head who may change it. */
  place: { key: string; intern: boolean } | null;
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
