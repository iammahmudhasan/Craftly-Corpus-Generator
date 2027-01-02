import type { AppScope, ConnectGuide } from './connect.types';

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

/** How a member starts from the other side. The apps move their menus now and then, so the steps stay short. */
export const guidesFor = (address: string): ConnectGuide[] => [
  {
    id: 'claude',
    label: 'Claude',
    steps: [
      { text: 'In Claude, open Settings, then Connectors, and choose Add custom connector.' },
      { text: 'Name it Craftly and paste this address:', copy: address },
      { text: 'Press Connect, sign in to Craftly and choose what Claude may do.' },
      { text: 'Ask Claude, for example:', copy: 'Mark my attendance in Craftly for today.' },
    ],
    note: 'In a Team or Enterprise account an owner adds the connector first; then every member connects with their own account.',
  },
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    steps: [
      { text: 'In ChatGPT on the web, open Settings and look for Apps, Connectors or Plugins, then add a custom MCP server.' },
      { text: 'Name it Craftly, choose OAuth and paste this address:', copy: address },
      { text: 'Connect it, sign in to Craftly and choose what ChatGPT may do.' },
    ],
    note: 'Whether your plan offers this, and the name of the menu, is up to OpenAI.',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    steps: [
      { text: 'Run this once in a terminal:', copy: `claude mcp add --transport http craftly ${address}` },
      { text: 'Start claude, type /mcp, choose craftly and sign in.' },
    ],
  },
];
