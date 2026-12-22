import type {
  DepartmentDefinition,
  DepartmentResourceType,
} from './departments.types';

export const CANONICAL_DEPARTMENTS: readonly DepartmentDefinition[] = [
  {
    id: 'operations',
    label: 'Operations',
    resourcesHeading: 'OPERATIONS RESOURCES',
    leadTitle: 'Chief Operating Officer',
    description: 'Delivery execution, corpus training workflows, and operating decisions.',
    defaultManager: 'Rayhan Habib Mohammad Shadhin',
  },
  {
    id: 'marketing',
    label: 'Marketing',
    resourcesHeading: 'MARKETING RESOURCES',
    leadTitle: 'Chief Marketing Officer',
    description: 'Campaign execution, growth experiments, and channel attribution.',
    defaultManager: 'Chief Executive Officer',
  },
  {
    id: 'human_resources',
    label: 'Human Resources',
    resourcesHeading: 'HR RESOURCES',
    leadTitle: 'Chief Human Resources Officer',
    description: 'Talent pipelines, onboarding readiness, and member care.',
    defaultManager: 'Chief Executive Officer',
  },
  {
    id: 'finance',
    label: 'Finance',
    resourcesHeading: 'FINANCE RESOURCES',
    leadTitle: 'Chief Financial Officer',
    description: 'Budget controls, payout reconciliation, and financial approvals.',
    defaultManager: 'Chief Executive Officer',
  },
  {
    id: 'public_relations',
    label: 'Public Relations',
    resourcesHeading: 'PUBLIC RELATIONS RESOURCES',
    leadTitle: 'Chief Public Relations Officer',
    description: 'Press relations, external partnerships, and brand messaging.',
    defaultManager: 'Chief Executive Officer',
  },
] as const;

export const DEPARTMENT_RESOURCE_TABS: readonly {
  id: DepartmentResourceType;
  label: string;
}[] = [
  { id: 'analytics', label: 'Analytics' },
  { id: 'members', label: 'Members' },
  { id: 'projects', label: 'Projects' },
  { id: 'applicants', label: 'Applicants' },
  { id: 'playbook', label: 'Playbook' },
  { id: 'blockers', label: 'Blockers' },
] as const;
