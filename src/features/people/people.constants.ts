import type { OrgBranch, PeopleFilter } from './people.types';

export const PEOPLE_PAGE_SIZE = 50;

/** The position without a department, for someone whose place is not known yet. */
export const PLAIN_MEMBER_KEY = 'member';

export const INTELLIGENCE_NAME = 'Specialized Intelligence Team';

export const PEOPLE_FILTERS: readonly { id: PeopleFilter; label: string }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'waiting', label: 'No position yet' },
  { id: 'member', label: 'Members' },
  { id: 'placed', label: 'In a position' },
  { id: 'dismissed', label: 'Dismissed' },
];

export const BRANCHES: readonly { id: OrgBranch; label: string }[] = [
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
];

export const EVENT_LABELS = {
  placed: 'Placed as',
  removed: 'Taken off the position',
  dismissed: 'Dismissed',
  reinstated: 'Brought back',
} as const;
