import React from 'react';
import { Bell, Bot, ChevronRight, ClipboardCheck, Database, Headphones, KeyRound, LogOut, MessageSquareWarning, Pencil, UserRound, Users } from 'lucide-react';
import type { WorkspaceSection } from '../../../../lib/workspaceNav';
import { NotificationCountBadge } from '../NotificationCountBadge';
import { UserAvatar } from '../../../../components/UserAvatar';

interface ProfileHubSectionProps {
  displayName: string;
  roleTitle: string;
  email?: string | null;
  avatarUrl?: string | null;
  isAdmin: boolean;
  waitingSignups: number;
  onSelectSection: (section: WorkspaceSection) => void;
  onEditProfile: () => void;
  onSignOut: () => void;
}

interface HubItem {
  section: WorkspaceSection;
  label: string;
  detail: string;
  icon: React.FC<{ className?: string }>;
  adminOnly?: boolean;
}

const GROUPS: readonly { title: string; items: readonly HubItem[] }[] = [
  {
    title: 'Workspace',
    items: [
      { section: 'people', label: 'People', detail: 'Company structure and positions', icon: Users },
      { section: 'training', label: 'Training', detail: 'Corpus Generator, uploads and prompt', icon: Database },
      { section: 'review', label: 'Case review', detail: 'Score cases and track member quality', icon: ClipboardCheck, adminOnly: true },
      { section: 'notifications', label: 'Notifications', detail: 'Workspace and pipeline updates', icon: Bell },
      { section: 'agent', label: 'Agent', detail: 'Automation and CLI tools', icon: Bot },
    ],
  },
  {
    title: 'Help',
    items: [
      { section: 'support', label: 'Support', detail: 'Guides and troubleshooting', icon: Headphones },
      { section: 'feedback', label: 'Feedback & bug reports', detail: 'Report a problem or suggest an improvement', icon: MessageSquareWarning },
    ],
  },
  {
    title: 'Account',
    items: [
      { section: 'account', label: 'Account details', detail: 'Profile, department and security', icon: UserRound },
      { section: 'developer', label: 'API & CLI access', detail: 'Upload keys and command-line upload', icon: KeyRound },
    ],
  },
];

const rowClass =
  'flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors cursor-pointer active:bg-zinc-50 hover:bg-zinc-50';

/** Phone Profile tab: account summary and every section that is not in the tab bar. */
export const ProfileHubSection: React.FC<ProfileHubSectionProps> = ({
  displayName,
  roleTitle,
  email,
  avatarUrl,
  isAdmin,
  waitingSignups,
  onSelectSection,
  onEditProfile,
  onSignOut,
}) => (
  <div className="mx-auto max-w-xl space-y-7">
    <section className="flex items-center gap-4">
      <UserAvatar name={displayName} avatarUrl={avatarUrl} size="profile" tone="dark" priority />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-bold text-black">{displayName}</h1>
        <p className="truncate text-[13px] text-zinc-600">{roleTitle}</p>
        {email && <p className="truncate text-[12px] text-zinc-400">{email}</p>}
        <button
          type="button"
          onClick={onEditProfile}
          className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:border-black cursor-pointer"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Edit profile
        </button>
      </div>
    </section>

    {GROUPS.map((group) => (
      <section key={group.title} aria-label={group.title}>
        <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{group.title}</h2>
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
          {group.items.filter((item) => isAdmin || !item.adminOnly).map(({ section, label, detail, icon: Icon }) => (
            <li key={section}>
              <button type="button" onClick={() => onSelectSection(section)} className={rowClass}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-black">{label}</span>
                  <span className="block truncate text-[12px] text-zinc-500">{detail}</span>
                </span>
                {section === 'people' && <NotificationCountBadge count={waitingSignups} placement="inline" what="sign-up" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    ))}

    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <button type="button" onClick={onSignOut} className={`${rowClass} text-red-600`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50">
          <LogOut className="h-[18px] w-[18px]" />
        </span>
        <span className="text-[14px] font-semibold">Sign out</span>
      </button>
    </div>
  </div>
);
