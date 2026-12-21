import React, { useMemo, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import {
  formatBytesCompact,
  formatRowDisplayFilename,
  type WorkspaceSectionSharedProps,
} from '../workspaceFormats';
import { NotificationsOptInCard } from '../components/NotificationsOptInCard';
import { useNotificationInbox } from '../notificationInbox.controller';
import { inboxKindLabel } from '../notificationInbox.model';

/** Notifications feed combining pipeline status transitions and system announcements. */
export const NotificationsSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  adminFilterMineOnly,
  onNavigateSection,
}) => {
  const [filter, setFilter] = useState<'all' | 'alerts' | 'pipeline' | 'system'>('all');
  const [readIds, setReadIds] = useState<Record<string, boolean>>({});
  // Opening this page marks the server inbox read (the bell badge clears); new ones stay bold here.
  const inbox = useNotificationInbox();

  const items = useMemo(() => {
    const pipelineItems = rows.slice(0, 8).map((row) => ({
      id: `upload-${row.id}`,
      category: 'pipeline' as const,
      title: `Archive ${formatRowDisplayFilename(row, isAdmin, adminFilterMineOnly)} · ${
        row.status || 'queued'
      }`,
      detail: `Training: ${row.training_status || 'none'} · Quality: ${
        row.quality_status || 'unchecked'
      } (${formatBytesCompact(row.file_size_bytes)})`,
      time: new Date(row.created_at).toLocaleString(),
    }));

    const systemItems = [
      {
        id: 'sys-corpus-host',
        category: 'system' as const,
        title: 'Corpus Generator workspace ready inside Training',
        detail: 'All uploads preserve contiguous disk serial 1..N and per-contributor 1..K views.',
        time: 'Active',
      },
      {
        id: 'sys-canonical-sync',
        category: 'system' as const,
        title: 'Automatic canonical serial storage naming active',
        detail: 'New ZIP uploads normalize automatically on publish; serial numbers never change once given.',
        time: 'Active',
      },
    ];

    const alertItems = inbox.items.map((n) => ({
      id: `inbox-${n.id}`,
      category: 'alerts' as const,
      title: n.title,
      detail: `${inboxKindLabel(n.kind)} · ${n.body}`,
      time: n.createdAt ? new Date(n.createdAt).toLocaleString() : '',
      fresh: inbox.newIds.has(n.id),
    }));

    const combined = [...alertItems, ...systemItems, ...pipelineItems];
    if (filter === 'all') return combined;
    return combined.filter((item) => item.category === filter);
  }, [rows, isAdmin, adminFilterMineOnly, filter, inbox.items, inbox.newIds]);

  const isRead = (item: (typeof items)[number]) =>
    Boolean(readIds[item.id]) || ('fresh' in item && !item.fresh);
  const unreadCount = items.filter((item) => !isRead(item)).length;

  const markAllRead = () => {
    const next: Record<string, boolean> = { ...readIds };
    for (const item of items) next[item.id] = true;
    setReadIds(next);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Notifications
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Activity & Alerts
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Pipeline status transitions and workspace announcements ({unreadCount} unread).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg border border-zinc-200 bg-[#F7F7F7]">
            {(['all', 'alerts', 'pipeline', 'system'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  filter === tab ? 'bg-[#09090B] text-white' : 'text-zinc-600 hover:text-black'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-black cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Mark all read</span>
          </button>
        </div>
      </div>

      <NotificationsOptInCard isAdmin={isAdmin} />

      <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {items.map((item) => {
          const read = isRead(item);
          return (
            <div
              key={item.id}
              onClick={() => setReadIds((prev) => ({ ...prev, [item.id]: true }))}
              className="px-6 py-4 flex items-start justify-between gap-4 hover:bg-zinc-50/70 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    read ? 'bg-zinc-200' : 'bg-[#09090B]'
                  }`}
                />
                <div className="min-w-0">
                  <p
                    className={`text-sm ${
                      read ? 'font-medium text-zinc-700' : 'font-semibold text-black'
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">{item.detail}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] text-zinc-400 tabular-nums hidden sm:inline">
                  {item.time}
                </span>
                {item.category === 'pipeline' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigateSection('training');
                    }}
                    className="px-2.5 py-1 rounded-md border border-zinc-200 bg-white hover:border-black text-[11px] font-medium text-black cursor-pointer"
                  >
                    Open
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
