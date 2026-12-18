import React from 'react';
import type { AdminTaskContributor } from '../../tasksAdmin.types';

const COLUMNS: readonly { key: keyof AdminTaskContributor; label: string; tone?: string }[] = [
  { key: 'total', label: 'Uploaded' },
  { key: 'accepted', label: 'Passed checks', tone: 'text-emerald-700' },
  { key: 'rejected', label: 'Failed checks', tone: 'text-rose-700' },
  { key: 'approved', label: 'Approved', tone: 'text-emerald-700' },
  { key: 'needs_fix', label: 'Needs fix', tone: 'text-amber-700' },
  { key: 'tier_b', label: 'Tier B+' },
];

/** Per-contributor task counts, busiest first. */
export const CodingTaskContributorsTable: React.FC<{ rows: AdminTaskContributor[] }> = ({ rows }) => (
  <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
    <table className="w-full min-w-[640px] text-left text-[12.5px]">
      <thead>
        <tr className="border-b border-zinc-100 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-zinc-400">
          <th className="px-4 py-2.5">Contributor</th>
          {COLUMNS.map((c) => (
            <th key={c.key} className="px-3 py-2.5 text-right">
              {c.label}
            </th>
          ))}
          <th className="px-4 py-2.5 text-right">Last upload</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-100">
        {rows.map((r) => (
          <tr key={r.user_id ?? r.name}>
            <td className="px-4 py-2.5 font-semibold text-black">{r.name}</td>
            {COLUMNS.map((c) => (
              <td key={c.key} className={`px-3 py-2.5 text-right tabular-nums ${c.tone ?? 'text-black'}`}>
                {String(r[c.key] ?? 0)}
              </td>
            ))}
            <td className="px-4 py-2.5 text-right text-zinc-500">{new Date(r.last_upload).toLocaleDateString()}</td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={COLUMNS.length + 2} className="px-4 py-6 text-center text-zinc-500">
              No coding tasks yet.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);
