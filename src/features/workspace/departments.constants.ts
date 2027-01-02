import type { DepartmentDefinition } from './departments.types';

export const CANONICAL_DEPARTMENTS: readonly DepartmentDefinition[] = [
  { id: 'operations', label: 'Operations' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'human_resources', label: 'Human Resources' },
  { id: 'finance', label: 'Finance' },
  { id: 'public_relations', label: 'Public Relations' },
  { id: 'engineering_research', label: 'Engineering & Research' },
];
