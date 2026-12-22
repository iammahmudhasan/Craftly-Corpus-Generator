import type { OrgBranch, PeopleFilter, SigningFilter } from './people.types';

export const PEOPLE_PAGE_SIZE = 50;

/** The position without a department, for someone whose place is not known yet. */
export const PLAIN_MEMBER_KEY = 'member';

export const INTELLIGENCE_NAME = 'Specialized Intelligence Team';

export const PEOPLE_FILTERS: readonly { id: PeopleFilter; label: string }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'waiting', label: 'No position yet' },
  { id: 'member', label: 'Members' },
  { id: 'placed', label: 'In a position' },
  { id: 'intern', label: 'Interns' },
  { id: 'dismissed', label: 'Removed' },
];

export const SIGNING_FILTERS: readonly { id: SigningFilter; label: string }[] = [
  { id: 'signed', label: 'Signed' },
  { id: 'unsigned', label: 'Came in, not signed' },
  { id: 'never', label: 'Never came in' },
];

export const BRANCHES: readonly { id: OrgBranch; label: string }[] = [
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
];

export const EVENT_LABELS = {
  placed: 'Placed as',
  removed: 'Taken off the position',
  dismissed: 'Removed',
  reinstated: 'Brought back',
  email_open: 'May apply again with the same email',
  email_blocked: 'Email blocked for good',
  intern_started: 'Started next to the position:',
  intern_ended: 'Internship ended:',
} as const;
