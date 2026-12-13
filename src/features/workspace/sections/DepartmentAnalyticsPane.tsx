import React from 'react';
import type { DepartmentAnalyticsSummary } from '../departmentSection.types';

export interface DepartmentAnalyticsPaneProps {
  analyticsSummary: DepartmentAnalyticsSummary;
}

export const DepartmentAnalyticsPane: React.FC<DepartmentAnalyticsPaneProps> = ({
  analyticsSummary,
}) => (
  <div className="space-y-6">
    <div>
      <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black">
        {analyticsSummary.departmentLabel}
      </h2>
      <p className="mt-1 text-xs text-zinc-500">
        Department performance cadence, member readiness, and operational throughput.
      </p>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Avg Performance</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {analyticsSummary.avgPerformanceScore}
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">
          Across {analyticsSummary.memberCount} member(s)
        </p>
      </div>

      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Avg Attendance</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {analyticsSummary.avgAttendancePct.toFixed(1)}%
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">14-day window presence</p>
      </div>

      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Verified Work Days</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {analyticsSummary.totalAcceptedWorkDays}
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">Accepted evidence count</p>
      </div>

      <div className="p-4 rounded-xl border border-zinc-200 bg-white">
        <p className="text-[11px] font-medium text-zinc-500">Open Blockers</p>
        <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
          {analyticsSummary.openBlockersCount}
        </p>
        <p className="mt-2 text-[11px] text-zinc-400">
          {analyticsSummary.activeProjectsCount} active project(s)
        </p>
      </div>
    </div>

    <div className="p-5 rounded-xl border border-zinc-200 bg-white space-y-3">
      <p className="text-xs font-bold text-black">Department Readiness Summary</p>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-zinc-600">
          <span>Attendance Consistency</span>
          <span className="tabular-nums font-medium text-black">
            {analyticsSummary.avgAttendancePct.toFixed(1)}%
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#09090B]"
            style={{ width: `${Math.min(100, Math.max(4, analyticsSummary.avgAttendancePct))}%` }}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-zinc-600">
          <span>Performance Index</span>
          <span className="tabular-nums font-medium text-black">
            {analyticsSummary.avgPerformanceScore}%
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-zinc-600"
            style={{ width: `${Math.min(100, Math.max(4, analyticsSummary.avgPerformanceScore))}%` }}
          />
        </div>
      </div>
    </div>
  </div>
);
