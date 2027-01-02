import type { AppScope } from './connect.types';

export const SCOPE_TEXT: Record<AppScope, { title: string; text: string; short: string }> = {
  'workspace:read': {
    title: 'See your workspace',
    text: 'Your attendance, submitted work, leave, uploads and notifications, and the projects and blockers of your department.',
    short: 'Can see',
  },
  'workspace:write': {
    title: 'Do things for you',
    text: 'Mark attendance, submit work, ask for leave, report a blocker, and take these back. It counts as done by you.',
    short: 'do things for you',
  },
  'team:manage': {
    title: 'Decide for your team',
    text: 'See who is there, review work and decide leave of the people you lead.',
    short: 'decide for your team',
  },
};

/** What an app did, by the name of its tool. */
export const DONE_TEXT: Record<string, string> = {
  mark_attendance: 'Marked attendance',
  submit_work: 'Submitted work',
  withdraw_work: 'Took back work',
  request_leave: 'Asked for leave',
  cancel_leave: 'Cancelled leave',
  report_blocker: 'Reported a blocker',
  mark_notifications_read: 'Marked notifications as read',
  review_work: 'Reviewed work',
  decide_leave: 'Decided leave',
};

export const mcpAddress = (origin: string) => `${origin}/mcp`;
