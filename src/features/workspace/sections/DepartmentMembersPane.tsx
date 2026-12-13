import React from 'react';
import type { DepartmentMembersPaneProps } from '../departmentSection.types';

export const DepartmentMembersPane: React.FC<DepartmentMembersPaneProps> = ({
  selectedMember,
  departmentRankLabel,
  acceptedWorkLabel,
}) => (
  <div>
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black truncate">
          {selectedMember.name}
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          {selectedMember.positionTitle} · {selectedMember.departmentLabel}
        </p>
      </div>

      <div className="text-right shrink-0">
        <p className="text-xl sm:text-[22px] font-bold tracking-tight text-black tabular-nums leading-none">
          #{selectedMember.rank}
        </p>
        <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
          {departmentRankLabel}
        </p>
      </div>
    </div>

    <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Performance</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {selectedMember.performanceScore}
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">Current 14-day evidence</p>
      </div>

      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Application</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {selectedMember.applicationScore}
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">Initial application quality</p>
      </div>

      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Attendance</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {selectedMember.attendancePct.toFixed(1)}%
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">{selectedMember.presentDays} present days</p>
      </div>

      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">{acceptedWorkLabel}</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {selectedMember.acceptedWorkDays}
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">Days with accepted evidence</p>
      </div>
    </div>

    <div className="mt-6 pt-5 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-8">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
          MANAGER
        </p>
        <p className="mt-1 text-xs font-medium text-zinc-800">{selectedMember.managerName}</p>
      </div>

      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
          LAST ACTIVE
        </p>
        <p className="mt-1 text-xs font-medium text-zinc-800 tabular-nums">
          {selectedMember.lastActiveLabel}
        </p>
      </div>

      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
          CONTACT
        </p>
        <p className="mt-1 text-xs font-medium text-black underline underline-offset-4">
          {selectedMember.contactLabel}
        </p>
      </div>
    </div>
  </div>
);
