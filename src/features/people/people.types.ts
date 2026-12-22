import type { DepartmentId } from '../../types/database';

export type OrgLevel = 'chairman' | 'vice_chairman' | 'director' | 'ceo' | 'chief' | 'head' | 'staff' | 'member';
export type OrgBranch = 'male' | 'female';
export type PeopleFilter = 'all' | 'waiting' | 'member' | 'placed' | 'intern' | 'dismissed';

/** 'top' is the board and the CEOs, 'member' is no department, 'intelligence' is a unit outside every department. */
export type PositionArea = DepartmentId | 'top' | 'member' | 'intelligence';

export interface OrgPosition {
  key: string;
  title: string;
  level: OrgLevel;
  department: DepartmentId | null;
  team: string | null;
  /** A special unit (docs/decisions/0028). */
  unit?: 'security' | 'intelligence' | null;
  single_seat: boolean;
}

/** Someone who holds a position, as every member sees them. */
export interface OrgPerson {
  id: string;
  name: string;
  avatar_url: string | null;
  position_key: string;
  branch: OrgBranch | null;
  interim: boolean;
  intern?: boolean;
}

export interface OrgChart {
  can_manage: boolean;
  positions: OrgPosition[];
  people: OrgPerson[];
  /** How many hold a position and side beyond the 30 listed. */
  more?: { position_key: string; branch: OrgBranch | null; count: number }[];
}

/** One row of the people database (Chairman and CEOs only). */
export interface MemberRow {
  id: string;
  name: string;
  email: string | null;
  avatar_url: string | null;
  title: string;
  joined_at: string;
  position_key: string | null;
  branch: OrgBranch | null;
  interim: boolean;
  /** Holds the position as an intern (docs/decisions/0034). */
  intern: boolean;
  /** An internship next to a permanent position. */
  side_position_key: string | null;
  status: Exclude<PeopleFilter, 'all' | 'intern'>;
  signed_version: number | null;
  signed_at: string | null;
  legal_name: string | null;
  /** Only from org_person, for a dismissed member. */
  may_reapply?: boolean;
}

export type SigningFilter = 'signed' | 'unsigned' | 'never';

/** A member in the list of signatures; it opens the same record as the people database. */
export interface SignatureRow extends MemberRow {
  last_seen_at: string | null;
  signing: SigningFilter;
}

export interface SignaturesPage {
  /** Null while nothing is published. */
  version: number | null;
  total: number;
  counts: Record<SigningFilter, number>;
  rows: SignatureRow[];
}

export interface PublishedConduct {
  version: number;
  title: string;
  body: string;
  published_at: string;
  signed: number;
}

export interface PeoplePage {
  total: number;
  counts: Record<PeopleFilter, number>;
  conduct: PublishedConduct | null;
  rows: MemberRow[];
}

export interface MemberEvent {
  id: number;
  action: 'placed' | 'removed' | 'dismissed' | 'reinstated' | 'email_open' | 'email_blocked' | 'intern_started' | 'intern_ended';
  detail: string;
  created_at: string;
  actor: string | null;
}

export interface PositionChoice {
  positionKey: string | null;
  branch: OrgBranch | null;
  interim: boolean;
  /** Null until somebody says it: a new person is never permanent by accident. */
  intern: boolean | null;
}
