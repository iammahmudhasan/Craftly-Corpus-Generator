import React, { useMemo } from 'react';
import { getGreetingByHour, type WorkspaceUploadSummaryRow } from '../../../lib/workspaceNav';
import {
  mergeWorkIntoHomeMetrics,
  type UploadDay,
  type WorkAttendanceRecord,
  type WorkTaskRecord,
} from '../../../lib/workspaceWork';
import { buildHomeStatusBullets, buildSmoothSplinePaths } from '../homeSection.model';

export interface HomeSectionLabels {
  totalAttendanceLabel: string;
  totalTaskDaysLabel: string;
  performanceSignalLabel: string;
  performanceGraphLabel: string;
}

export interface HomeSectionViewProps {
  rows: WorkspaceUploadSummaryRow[];
  loading: boolean;
  isResolvingProfile: boolean;
  displayName: string;
  userId?: string | null;
  workTasks?: WorkTaskRecord[];
  attendanceRecords?: WorkAttendanceRecord[];
  uploadDays?: UploadDay[];
  labels: HomeSectionLabels;
}

export const HomeSectionView: React.FC<HomeSectionViewProps> = ({
  rows,
  loading,
  isResolvingProfile,
  displayName,
  userId,
  workTasks = [],
  attendanceRecords = [],
  uploadDays,
  labels,
}) => {
  const greeting = getGreetingByHour();
  const unified = useMemo(
    () =>
      mergeWorkIntoHomeMetrics({
        uploadRows: rows,
        workTasks,
        attendanceRecords,
        currentUserId: userId,
        uploadDays,
      }),
    [rows, workTasks, attendanceRecords, userId, uploadDays]
  );

  const seriesValues = useMemo(
    () => unified.series.map((point) => point.signal),
    [unified.series]
  );
  const svgWidth = 840;
  const svgHeight = 170;
  const { linePath, areaPath } = useMemo(
    () => buildSmoothSplinePaths(seriesValues, svgWidth, svgHeight, 18),
    [seriesValues]
  );

  const statusBullets = useMemo(
    () =>
      buildHomeStatusBullets({
        activeDays30Count: unified.activeDays30Count,
        totalTaskDays: unified.totalTaskDays,
        totalActiveUploads: unified.totalActiveUploads,
        totalSubmittedTasks: unified.totalSubmittedTasks,
      }),
    [
      unified.activeDays30Count,
      unified.totalTaskDays,
      unified.totalActiveUploads,
      unified.totalSubmittedTasks,
    ]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] sm:text-[30px] font-bold tracking-tight text-black leading-tight">
          {isResolvingProfile ? `${greeting}.` : `${greeting}, ${displayName}.`}
        </h1>
        <p className="mt-1.5 text-[13px] sm:text-sm text-zinc-500">
          Here is your workspace overview
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <div className="rounded-2xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <p className="text-xs font-medium text-zinc-500">{labels.totalAttendanceLabel}</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-black tabular-nums leading-none">
            {loading ? '—' : unified.totalAttendanceDays.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <p className="text-xs font-medium text-zinc-500">{labels.totalTaskDaysLabel}</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-black tabular-nums leading-none">
            {loading ? '—' : unified.totalTaskDays.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-black bg-[#09090B] px-6 py-5 shadow-sm text-white">
          <p className="text-xs font-medium text-zinc-300">{labels.performanceSignalLabel}</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-white tabular-nums leading-none">
            {loading ? '—' : `${unified.performanceSignalPct}%`}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/90 bg-white p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <h2 className="text-sm font-bold text-black">{labels.performanceGraphLabel}</h2>

        <div className="mt-5 w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            preserveAspectRatio="none"
            className="w-full h-36 sm:h-44 block"
            role="img"
            aria-label="14-day workspace performance signal curve"
          >
            <defs>
              <linearGradient id="workspacePerfAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#18181B" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#18181B" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#workspacePerfAreaFill)" />
            <path
              d={linePath}
              fill="none"
              stroke="#09090B"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>

        <ul className="mt-5 space-y-2">
          {statusBullets.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2.5 text-[12.5px] text-zinc-700 leading-relaxed"
            >
              <span
                className="mt-[7px] w-1 h-1 rounded-full bg-black shrink-0"
                aria-hidden="true"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
