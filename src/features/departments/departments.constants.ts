import type { DepartmentId } from '../../types/database';
import type { ItemKind } from './departments.types';

export const HANDBOOK_BUCKET = 'department-playbooks';
export const HANDBOOK_MAX_BYTES = 20 * 1024 * 1024;

export const UNIT_ABOUT: Record<DepartmentId, string> = {
  operations: 'Builds and runs the models, data and products. The Security Team is here.',
  marketing: 'Brings Craftly to people: content, design, community.',
  human_resources: 'Hires people, helps them start and looks after them.',
  finance: 'Budgets, payments and grants.',
  public_relations: 'Press, partners, government and events.',
  engineering_research: 'Builds the workspace, runs our own machines and the peer-to-peer network, and turns research into things we use.',
};
export const SPECIAL_UNIT_ABOUT = 'Reports to the CEO. Only the Chairman, the CEOs and this team see it.';

export const TEAM_NAME = 'Specialized Security Team';
export const TEAM_ABOUT = 'Part of Operations. Tests, protects and watches over the models, apps and data.';

export const DEPARTMENT_IDS: readonly DepartmentId[] = ['operations', 'marketing', 'human_resources', 'finance', 'public_relations', 'engineering_research'];

/** The two states of an item: at work, and finished. */
export const ITEM_STATES: Record<ItemKind, { open: string; done: string; openLabel: string; doneLabel: string; finish: string; reopen: string }> = {
  projects: { open: 'active', done: 'done', openLabel: 'Active', doneLabel: 'Done', finish: 'Mark as done', reopen: 'Make active again' },
  blockers: { open: 'open', done: 'solved', openLabel: 'Open', doneLabel: 'Solved', finish: 'Mark as solved', reopen: 'Open again' },
};
