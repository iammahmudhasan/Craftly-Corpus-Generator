/** Phone navigation: five bottom tabs, with the remaining sections under the Profile tab. */
import type { WorkspaceSection } from '../../lib/workspaceNav';

export type MobileTabId = 'home' | 'work' | 'department' | 'chat' | 'menu';

export interface MobileTab {
  id: MobileTabId;
  label: string;
}

export const MOBILE_TABS: readonly MobileTab[] = [
  { id: 'home', label: 'Home' },
  { id: 'work', label: 'Work' },
  { id: 'department', label: 'Dept' },
  { id: 'chat', label: 'Chat' },
  { id: 'menu', label: 'Profile' },
];

/** Sections opened from the Profile tab; on phones they show a back button to it. */
const PROFILE_CHILD_TITLES: Partial<Record<WorkspaceSection, string>> = {
  meetings: 'Meetings',
  people: 'People',
  training: 'Training',
  review: 'Review',
  support: 'Support',
  agent: 'Agent',
  developer: 'API & CLI',
  feedback: 'Feedback',
  account: 'Account',
};

export function activeMobileTab(section: WorkspaceSection): MobileTabId | null {
  if (section === 'home' || section === 'work' || section === 'department' || section === 'chat') return section;
  if (section === 'menu' || section in PROFILE_CHILD_TITLES) return 'menu';
  return null; // notifications: reached from the top bar bell
}

/** Title for the phone top bar when the section is a sub-page of Profile; null otherwise. */
export function profileChildTitle(section: WorkspaceSection): string | null {
  return PROFILE_CHILD_TITLES[section] ?? null;
}
