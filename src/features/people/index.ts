export { PeopleSection } from './components/PeopleSection';
export { WaitingForPosition } from './components/WaitingForPosition';
export { MemberDialog } from './components/MemberDialog';
export { PositionPicker } from './components/PositionPicker';
export { BRANCHES, INTELLIGENCE_NAME } from './people.constants';
export { useAction, useOrgChart, usePeople } from './people.controller';
export { canIntern, choiceProblem } from './people.model';
export { fetchOrgPerson } from './people.service';
export type { MemberRow, OrgBranch, OrgChart, PositionArea, PositionChoice } from './people.types';
