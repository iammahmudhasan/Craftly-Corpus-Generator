import React from 'react';
import { ERROR_TAG_LABELS } from '../review.constants';
import { DEFECT_GUIDANCE } from '../review.guidance';
import { useDefectTrends } from '../reviewCoaching.controller';
import { defectRate, weeklyRateChange } from '../reviewCoaching.model';
import type { TagCount } from '../reviewCoaching.types';

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);

const Tags: React.FC<{ tags: TagCount[] }> = ({ tags }) => (
  <span className="flex flex-wrap gap-1">
    {tags.map((t) => (
      <span key={t.tag} className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-medium text-rose-700">
        {ERROR_TAG_LABELS[t.tag] ?? t.tag} × {t.count}
      </span>
    ))}
  </span>
);

const Table: React.FC<{ title: string; rows: { key: string; reviewed: number; defective: number; top_tags: TagCount[] }[] }> = ({ title, rows }) => (
  <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
    <h3 className="border-b border-zinc-100 px-4 py-3.5 text-[14px] font-semibold text-black">{title}</h3>
    {rows.length === 0 ? (
      <p className="px-4 py-6 text-center text-[13px] text-zinc-500">No reviewed cases in this period.</p>
    ) : (
      <ul className="divide-y divide-zinc-100">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 py-2.5 md:grid-cols-[minmax(0,1fr)_120px_minmax(0,1.4fr)] md:items-center">
            <span className="truncate text-[13px] font-semibold text-black">{r.key}</span>
            <span className="text-right text-[12.5px] tabular-nums text-zinc-600 md:text-left">
              {pct(defectRate(r.defective, r.reviewed))} of {r.reviewed}
            </span>
            <span className="col-span-2 md:col-span-1">
              <Tags tags={r.top_tags} />
            </span>
          </li>
        ))}
      </ul>
    )}
  </section>
);

/** Which defects are common and where, with the prompt rule that would prevent each one. */
export const DefectTrendsSection: React.FC<{ weeks: number; refreshKey: number }> = ({ weeks, refreshKey }) => {
  const { trends, error, loading } = useDefectTrends(weeks, refreshKey);
  if (error) return <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</p>;
  if (!trends) return <p className="text-[13px] text-zinc-500">{loading ? 'Loading defect trends…' : 'No data.'}</p>;
  const change = weeklyRateChange(trends.weeks);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Reviewed cases', value: trends.reviewed.toLocaleString() },
          { label: 'Defect rate', value: pct(defectRate(trends.defective, trends.reviewed)) },
          { label: 'Last week vs before', value: change == null ? '—' : `${change > 0 ? '+' : ''}${Math.round(change * 100)} pts`, tone: change == null ? '' : change > 0 ? 'text-rose-700' : 'text-emerald-700' },
        ].map((t) => (
          <div key={t.label} className="rounded-2xl border border-zinc-200/90 bg-white px-4 py-3.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">{t.label}</p>
            <p className={`mt-1 text-xl font-bold tabular-nums text-black ${t.tone ?? ''}`}>{t.value}</p>
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-zinc-200/90 bg-white">
        <header className="border-b border-zinc-100 px-4 py-3.5">
          <h3 className="text-[14px] font-semibold text-black">Most common defects → prompt fixes</h3>
          <p className="text-[12px] text-zinc-500">Strengthen these rules in the generator prompt; the release notes tell contributors what changed.</p>
        </header>
        {trends.tags.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-zinc-500">No defects recorded in this period.</p>
        ) : (
          <ol className="divide-y divide-zinc-100">
            {trends.tags.slice(0, 8).map((t) => (
              <li key={t.tag} className="px-4 py-3">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] font-semibold text-black">{ERROR_TAG_LABELS[t.tag] ?? t.tag}</span>
                  <span className="text-[12px] tabular-nums text-zinc-500">
                    {t.count} case{t.count === 1 ? '' : 's'} · {pct(defectRate(t.count, trends.reviewed))}
                  </span>
                </p>
                {DEFECT_GUIDANCE[t.tag] && <p className="mt-0.5 text-[12px] text-zinc-600">Prompt rule: {DEFECT_GUIDANCE[t.tag].promptRule}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      <Table title="By week" rows={[...trends.weeks].reverse().map((w) => ({
        key: new Date(w.week).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        reviewed: w.reviewed,
        defective: w.defective,
        top_tags: Object.entries(w.tags).map(([tag, count]) => ({ tag, count }) as TagCount).sort((a, b) => b.count - a.count).slice(0, 3),
      }))} />
      <Table title="By task" rows={trends.by_task.map((t) => ({ key: t.task, ...t }))} />
      <Table title="By contributor" rows={trends.by_contributor.map((c) => ({ key: c.name, ...c }))} />
    </div>
  );
};
