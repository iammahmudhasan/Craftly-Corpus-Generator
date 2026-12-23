import React, { useState } from 'react';
import { Activity, Bell, Briefcase, Building2, ChevronRight, FileArchive, MessageSquareText, ShieldCheck, Sparkles, UserPlus, type LucideIcon } from 'lucide-react';
import { formatBytesCompact, formatRowDisplayFilename, type WorkspaceSectionSharedProps } from '../workspaceFormats';
import { NotificationsOptInCard } from '../components/NotificationsOptInCard';
import { useNotificationInbox } from '../notificationInbox.controller';
import { inboxKindLabel, whenShort } from '../notificationInbox.model';

const ICONS: Record<string, LucideIcon> = {
  signup: UserPlus,
  position: Building2,
  work: Briefcase,
  prompt_update: Sparkles,
  feedback: MessageSquareText,
  upload_held: FileArchive,
  ops_health: Activity,
  security: ShieldCheck,
};

const Row: React.FC<{ icon: LucideIcon; title: string; detail: string; time: string; fresh?: boolean; onOpen?: () => void }> = ({ icon: Icon, title, detail, time, fresh, onOpen }) => {
  const Tag = onOpen ? 'button' : 'div';
  return (
    <li>
      <Tag {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})} className={`flex w-full items-start gap-3.5 px-4 py-3.5 text-left sm:px-5 ${onOpen ? 'cursor-pointer hover:bg-zinc-50' : ''}`}>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${fresh ? 'bg-[#09090B] text-white' : 'bg-zinc-100 text-zinc-700'}`}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[14.5px] leading-snug [overflow-wrap:anywhere] ${fresh ? 'font-semibold text-black' : 'font-medium text-zinc-800'}`}>{title}</span>
          <span className="mt-0.5 line-clamp-3 block text-[13px] leading-snug text-zinc-600 [overflow-wrap:anywhere]">{detail}</span>
          <span className="mt-1 block text-[12px] tabular-nums text-zinc-500">{fresh && <span className="mr-2 font-semibold text-black">New</span>}{time}</span>
        </span>
        {onOpen && <ChevronRight className="mt-2.5 h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />}
      </Tag>
    </li>
  );
};

/**
 * What the server told this person. Opening the page marks all of it as read for good; what
 * was new says so during this visit. Uploads are a history and are never "unread".
 */
export const NotificationsSection: React.FC<WorkspaceSectionSharedProps> = ({ rows, isAdmin, adminFilterMineOnly, onNavigateSection }) => {
  const [tab, setTab] = useState<'alerts' | 'uploads'>('alerts');
  const inbox = useNotificationInbox();
  const fresh = inbox.items.filter((n) => inbox.newIds.has(n.id)).length;
  const empty = tab === 'alerts' ? !inbox.items.length : !rows.length;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-black sm:text-[28px]">Notifications</h1>
          <p className="mt-1 text-[14px] text-zinc-600">{inbox.loading ? 'Loading' : fresh ? `${fresh} new` : 'Nothing new'}</p>
        </div>
        <div className="flex gap-2" role="tablist" aria-label="Notifications">
          {(['alerts', 'uploads'] as const).map((name) => (
            <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)} className={`h-10 cursor-pointer rounded-full px-4 text-[14px] font-medium capitalize ${tab === name ? 'bg-[#09090B] text-white' : 'bg-zinc-100 text-zinc-700 hover:text-black'}`}>{name}</button>
          ))}
        </div>
      </div>

      <NotificationsOptInCard isAdmin={isAdmin} />

      {empty && !inbox.loading ? (
        <p className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-6 py-14 text-center text-[14px] text-zinc-600"><Bell className="h-6 w-6 text-zinc-400" aria-hidden="true" />{tab === 'alerts' ? 'Nothing has been sent to you yet.' : 'No uploads yet.'}</p>
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
          {tab === 'alerts'
            ? inbox.items.map((n) => (
                <Row key={n.id} icon={ICONS[n.kind] ?? Bell} title={n.title} detail={n.body} time={`${inboxKindLabel(n.kind)} · ${whenShort(n.createdAt)}`} fresh={inbox.newIds.has(n.id)} onOpen={n.url.startsWith('/#') ? () => (window.location.hash = n.url.slice(2)) : undefined} />
              ))
            : rows.slice(0, 20).map((row) => (
                <Row key={row.id} icon={FileArchive} title={formatRowDisplayFilename(row, isAdmin, adminFilterMineOnly)} detail={`${row.status || 'queued'} · quality ${row.quality_status || 'unchecked'} · ${formatBytesCompact(row.file_size_bytes)}`} time={whenShort(row.created_at)} onOpen={() => onNavigateSection('training')} />
              ))}
        </ul>
      )}
    </div>
  );
};
