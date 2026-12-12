import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Headphones,
  Lock,
  Search,
  Terminal,
  Upload,
} from 'lucide-react';
export { TrainingSectionShell } from '../features/workspace/sections/TrainingSectionShell';
export { NotificationsSection } from '../features/workspace/sections/NotificationsSection';
import { ChatSection as ChatSectionView } from '../features/workspace/sections/ChatSection';
import { FeedbackSection as FeedbackSectionView } from '../features/workspace/sections/FeedbackSection';
export type { WorkspaceSectionSharedProps } from '../features/workspace/workspaceFormats';

export const ChatSection: React.FC<WorkspaceSectionSharedProps> = (props) => (
  <ChatSectionView
    {...props}
    placeholder="Write a message"
    switchUpLabel="Switch up to superior unit"
    switchDownLabel="Switch down to your own unit"
    bumpRpcName="bump_unit_chat_message"
    seenRpcName="mark_unit_chat_seen"
  />
);

export const FeedbackSection: React.FC<WorkspaceSectionSharedProps> = (props) => (
  <FeedbackSectionView
    {...props}
    sidebarHeading="FEEDBACK"
    subtitle="Bug reports and feature requests."
    realtimeChannel="workspace_feedback_realtime"
    realtimeEventType="postgres_changes"
  />
);
import {
  getGreetingByHour,
  type WorkspaceSection,
} from '../lib/workspaceNav';
import { mergeWorkIntoHomeMetrics } from '../lib/workspaceWork';
import { WorkSectionView } from '../features/workspace/sections/WorkSectionView';
import type { WorkSectionLabels } from '../features/workspace/workSection.types';
import {
  buildDepartmentAnalytics,
  buildDepartmentHandbookPdfBytes,
  buildDepartmentMembersForView,
  buildDepartmentPlaybookStoragePath,
  buildDepartmentPlaybookView,
  buildDepartmentResourcesForView,
  getDepartmentDefinition,
  resolveDepartmentAccess,
  type DepartmentId,
  type DepartmentResourceItem,
  type DepartmentResourceType,
  type LiveDepartmentMemberRow,
  type LiveDepartmentPlaybookRow,
} from '../lib/workspaceDepartments';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { WorkspaceSectionSharedProps } from '../features/workspace/workspaceFormats';

function buildSmoothSplinePaths(
  values: number[],
  width: number,
  height: number,
  padY = 16
): { linePath: string; areaPath: string } {
  const safeValues = values.length >= 2 ? values : [50, 50, 50, 50, 50, 50];
  const maxIdx = Math.max(1, safeValues.length - 1);
  const usableH = Math.max(20, height - padY * 2);

  const coords = safeValues.map((val, idx) => {
    const x = (idx / maxIdx) * width;
    const clamped = Math.max(0, Math.min(100, val));
    const y = padY + ((100 - clamped) / 100) * usableH;
    return { x, y };
  });

  let line = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    line += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const area = `${line} L ${width.toFixed(2)} ${height.toFixed(2)} L 0 ${height.toFixed(2)} Z`;
  return { linePath: line, areaPath: area };
}

export const HomeSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  loading,
  isResolvingProfile,
  displayName,
  userId,
  workTasks = [],
  attendanceRecords = [],
}) => {
  const greeting = getGreetingByHour();
  const unified = useMemo(
    () =>
      mergeWorkIntoHomeMetrics({
        uploadRows: rows,
        workTasks,
        attendanceRecords,
        currentUserId: userId,
      }),
    [rows, workTasks, attendanceRecords, userId]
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

  const statusBullets = useMemo(() => {
    const bullets: string[] = [];
    if (unified.activeDays30Count >= 5) {
      bullets.push(
        `Attendance rhythm shows steady activity across ${unified.activeDays30Count} day(s).`
      );
    } else {
      bullets.push('Attendance rhythm needs more consistency.');
    }

    if (unified.totalTaskDays >= 5) {
      bullets.push(
        `Task evidence is verified across ${unified.totalTaskDays} active completion day(s).`
      );
    } else {
      bullets.push('Task evidence needs more verified days.');
    }

    if (unified.totalActiveUploads > 0 || unified.totalSubmittedTasks > 0) {
      bullets.push('Workspace Work submissions and Training pipeline sync are active.');
    } else {
      bullets.push('Workspace modules and Training Corpus Generator are ready.');
    }
    return bullets;
  }, [
    unified.activeDays30Count,
    unified.totalTaskDays,
    unified.totalActiveUploads,
    unified.totalSubmittedTasks,
  ]);

  const totalAttendanceValue = unified.totalAttendanceDays;
  const totalTaskDaysValue = unified.totalTaskDays;

  return (
    <div className="space-y-6">
      {/* Greeting Header matching reference 1:1 */}
      <div>
        <h1 className="text-[26px] sm:text-[30px] font-bold tracking-tight text-black leading-tight">
          {isResolvingProfile ? `${greeting}.` : `${greeting}, ${displayName}.`}
        </h1>
        <p className="mt-1.5 text-[13px] sm:text-sm text-zinc-500">
          Here is your workspace overview
        </p>
      </div>

      {/* Three Summary Metric Cards matching reference */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <div className="rounded-2xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <p className="text-xs font-medium text-zinc-500">Total Attendance</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-black tabular-nums leading-none">
            {loading ? '—' : totalAttendanceValue.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-200/90 bg-white px-6 py-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          <p className="text-xs font-medium text-zinc-500">Total Task Days</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-black tabular-nums leading-none">
            {loading ? '—' : totalTaskDaysValue.toLocaleString()}
          </p>
        </div>

        <div className="rounded-2xl border border-black bg-[#09090B] px-6 py-5 shadow-sm text-white">
          <p className="text-xs font-medium text-zinc-300">Performance Signal</p>
          <p className="mt-2.5 text-3xl sm:text-[32px] font-bold tracking-tight text-white tabular-nums leading-none">
            {loading ? '—' : `${unified.performanceSignalPct}%`}
          </p>
        </div>
      </div>

      {/* Performance Graph Card matching reference */}
      <div className="rounded-2xl border border-zinc-200/90 bg-white p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <h2 className="text-sm font-bold text-black">Performance Graph</h2>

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
              <span className="mt-[7px] w-1 h-1 rounded-full bg-black shrink-0" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

const WORK_SECTION_LABELS: WorkSectionLabels = {
  subtitle: 'Presence, task submissions, attendance, leave, and personal records.',
  actionsHeading: 'ACTIONS',
  myRecordsHeading: 'MY RECORDS',
  submitTaskHeading: 'Submit Task',
  requestLeaveHeading: 'Request Leave',
  attendanceMarkedHeading: 'Attendance Marked',
  taskHistoryHeading: 'Task History',
  attendanceHistoryHeading: 'Attendance History',
  uploadFilesLabel: 'Upload files',
};

export const WorkSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  displayName,
  userId,
  profile,
  workTasks = [],
  attendanceRecords = [],
  leaveRequests = [],
  onWorkTasksChange,
  onWorkAttendanceChange,
  onWorkLeavesChange,
}) => (
  <WorkSectionView
    rows={rows}
    isAdmin={isAdmin}
    displayName={displayName}
    userId={userId}
    profile={profile}
    workTasks={workTasks}
    attendanceRecords={attendanceRecords}
    leaveRequests={leaveRequests}
    onWorkTasksChange={onWorkTasksChange}
    onWorkAttendanceChange={onWorkAttendanceChange}
    onWorkLeavesChange={onWorkLeavesChange}
    labels={WORK_SECTION_LABELS}
  />
);

export const DepartmentSection: React.FC<WorkspaceSectionSharedProps> = ({
  rows,
  isAdmin,
  displayName,
  userId,
  userEmail,
  profile,
  onNavigateSection,
}) => {
  const access = useMemo(
    () =>
      resolveDepartmentAccess({
        profile,
        isAdmin,
        displayName,
      }),
    [profile, isAdmin, displayName]
  );

  const [selectedDepartmentId, setSelectedDepartmentId] = useState<DepartmentId>(
    access.assignedDepartment
  );
  const effectiveDepartmentId: DepartmentId = access.canAccessDepartment(selectedDepartmentId)
    ? selectedDepartmentId
    : access.assignedDepartment;

  useEffect(() => {
    setSelectedDepartmentId(access.assignedDepartment);
  }, [access.assignedDepartment]);

  const [selectedResource, setSelectedResource] = useState<DepartmentResourceType>('members');
  const allowedResourceSet = useMemo(
    () => new Set(access.allowedResourceTabs.map((t) => t.id)),
    [access.allowedResourceTabs]
  );
  const effectiveResource: DepartmentResourceType = allowedResourceSet.has(selectedResource)
    ? selectedResource
    : 'members';

  const [memberSearchOpen, setMemberSearchOpen] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [liveMembers, setLiveMembers] = useState<LiveDepartmentMemberRow[]>([]);
  const [liveResources, setLiveResources] = useState<DepartmentResourceItem[]>([]);
  const [livePlaybook, setLivePlaybook] = useState<LiveDepartmentPlaybookRow | null>(null);
  const [playbookDownloading, setPlaybookDownloading] = useState(false);
  const [playbookUploading, setPlaybookUploading] = useState(false);
  const [playbookStatusNote, setPlaybookStatusNote] = useState<string | null>(null);
  const playbookInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPlaybookStatusNote(null);
    if (!isSupabaseConfigured || !userId) return;
    let cancelled = false;

    const loadDepartmentData = async () => {
      try {
        const rpcRes = await supabase.rpc('get_department_members', {
          target_department: effectiveDepartmentId,
        });
        if (!cancelled && !rpcRes.error && Array.isArray(rpcRes.data)) {
          setLiveMembers(rpcRes.data as LiveDepartmentMemberRow[]);
        } else if (!cancelled && rpcRes.error) {
          setLiveMembers([]);
        }
      } catch {
        if (!cancelled) setLiveMembers([]);
      }

      try {
        const resQuery = await supabase
          .from('department_resources')
          .select('id, resource_type, title, summary, status, owner_name, updated_at')
          .eq('department_id', effectiveDepartmentId)
          .order('created_at', { ascending: false })
          .limit(50);

        if (!cancelled && !resQuery.error && Array.isArray(resQuery.data)) {
          const mapped = (
            resQuery.data as Array<{
              id: string;
              resource_type: Exclude<DepartmentResourceType, 'analytics' | 'members'>;
              title: string;
              summary: string;
              status: string;
              owner_name?: string | null;
              updated_at?: string | null;
            }>
          ).map((r) => ({
            id: r.id,
            resourceType: r.resource_type,
            title: r.title,
            summary: r.summary,
            status: r.status,
            ownerName: r.owner_name || 'Department Lead',
            updatedLabel: r.updated_at ? new Date(r.updated_at).toLocaleDateString() : 'Active',
          }));
          setLiveResources(mapped);
        } else if (!cancelled && resQuery.error) {
          setLiveResources([]);
        }
      } catch {
        if (!cancelled) setLiveResources([]);
      }

      try {
        const playbookRes = await supabase
          .from('department_playbooks')
          .select('department_id, title, subtitle, filename, storage_path, file_size_bytes, updated_at')
          .eq('department_id', effectiveDepartmentId)
          .maybeSingle();

        if (!cancelled && !playbookRes.error && playbookRes.data) {
          setLivePlaybook(playbookRes.data as LiveDepartmentPlaybookRow);
        } else if (!cancelled) {
          setLivePlaybook(null);
        }
      } catch {
        if (!cancelled) setLivePlaybook(null);
      }
    };

    void loadDepartmentData();
    return () => {
      cancelled = true;
    };
  }, [effectiveDepartmentId, userId]);

  const activeDeptDef = useMemo(
    () => getDepartmentDefinition(effectiveDepartmentId),
    [effectiveDepartmentId]
  );

  const members = useMemo(
    () =>
      buildDepartmentMembersForView({
        departmentId: effectiveDepartmentId,
        access,
        currentUserId: userId,
        currentUserName: displayName,
        currentUserEmail: userEmail,
        liveMembers,
        uploadRows: rows,
      }),
    [effectiveDepartmentId, access, userId, displayName, userEmail, liveMembers, rows]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) || m.positionTitle.toLowerCase().includes(q)
    );
  }, [members, memberSearchQuery]);

  const selectedMember = useMemo(() => {
    const found = filteredMembers.find((m) => m.id === selectedMemberId);
    return found ?? filteredMembers[0] ?? members[0] ?? null;
  }, [filteredMembers, selectedMemberId, members]);

  useEffect(() => {
    if (selectedMember && selectedMember.id !== selectedMemberId) {
      setSelectedMemberId(selectedMember.id);
    }
  }, [selectedMember, selectedMemberId]);

  const resourceItems = useMemo(
    () =>
      buildDepartmentResourcesForView({
        departmentId: effectiveDepartmentId,
        access,
        liveResources,
        uploadRows: rows,
      }),
    [effectiveDepartmentId, access, liveResources, rows]
  );

  const activeResourceItems = useMemo(
    () => resourceItems.filter((item) => item.resourceType === effectiveResource),
    [resourceItems, effectiveResource]
  );

  const activeResourceLabel =
    access.allowedResourceTabs.find((tab) => tab.id === effectiveResource)?.label ?? 'Resources';

  const playbookView = useMemo(
    () =>
      buildDepartmentPlaybookView({
        departmentId: effectiveDepartmentId,
        livePlaybook,
      }),
    [effectiveDepartmentId, livePlaybook]
  );

  const analyticsSummary = useMemo(
    () =>
      buildDepartmentAnalytics({
        departmentId: effectiveDepartmentId,
        members,
        resources: resourceItems,
      }),
    [effectiveDepartmentId, members, resourceItems]
  );

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handleDownloadPlaybookPdf = async () => {
    if (playbookDownloading) return;
    setPlaybookDownloading(true);
    setPlaybookStatusNote(null);

    try {
      if (playbookView.storagePath && isSupabaseConfigured) {
        const { data: downloadedBlob, error: dlErr } = await supabase.storage
          .from('department-playbooks')
          .download(playbookView.storagePath);
        if (!dlErr && downloadedBlob) {
          triggerBlobDownload(downloadedBlob, playbookView.filename);
          return;
        }
      }

      const fallbackBytes = buildDepartmentHandbookPdfBytes(effectiveDepartmentId);
      const fallbackCopy = new Uint8Array(fallbackBytes.length);
      fallbackCopy.set(fallbackBytes);
      triggerBlobDownload(
        new Blob([fallbackCopy.buffer], { type: 'application/pdf' }),
        playbookView.filename
      );
    } catch {
      setPlaybookStatusNote('Unable to download handbook PDF right now.');
    } finally {
      setPlaybookDownloading(false);
    }
  };

  const handleUploadPlaybookPdf = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !access.canManageResources || !userId) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setPlaybookStatusNote('Please select a valid .PDF document.');
      return;
    }

    setPlaybookUploading(true);
    setPlaybookStatusNote(null);
    const storagePath = buildDepartmentPlaybookStoragePath(effectiveDepartmentId, file.name);

    try {
      const { error: uploadErr } = await supabase.storage
        .from('department-playbooks')
        .upload(storagePath, file, {
          contentType: 'application/pdf',
          upsert: true,
        });

      if (uploadErr) {
        throw new Error(uploadErr.message);
      }

      const nextRow: LiveDepartmentPlaybookRow = {
        department_id: effectiveDepartmentId,
        title: `${activeDeptDef.label} Executive Handbook`,
        subtitle: `Workspace product manual for ${activeDeptDef.label} executives.`,
        filename: file.name,
        storage_path: storagePath,
        file_size_bytes: file.size,
        updated_at: new Date().toISOString(),
      };

      const { error: upsertErr } = await supabase
        .from('department_playbooks')
        .upsert(
          {
            ...nextRow,
            updated_by: userId,
          },
          { onConflict: 'department_id' }
        );

      if (upsertErr) {
        throw new Error(upsertErr.message);
      }

      setLivePlaybook(nextRow);
      setPlaybookStatusNote(`Updated ${activeDeptDef.label} handbook PDF.`);
    } catch (err) {
      setPlaybookStatusNote(
        err instanceof Error ? err.message : 'Unable to upload department playbook PDF.'
      );
    } finally {
      setPlaybookUploading(false);
    }
  };

  return (
    <div>
      {/* Department Page Header matching reference screenshot */}
      <div className="pb-5 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black leading-tight">
            Department
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Department resources, review queues, and operating decisions.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-medium text-zinc-700 self-start sm:self-auto shrink-0">
          {!access.canAccessAllDepartments && <Lock className="w-3 h-3 text-zinc-500 shrink-0" />}
          <span>
            {access.canAccessAllDepartments
              ? 'CEO · All 5 Departments'
              : `${activeDeptDef.label} · ${access.positionTitle}`}
          </span>
        </span>
      </div>

      {/* Reference Two-Column Monochrome Split */}
      <div className="flex flex-col lg:flex-row min-w-0">
        {/* Left Sub-Sidebar: DEPARTMENTS, <DEPT> RESOURCES, MEMBERS */}
        <div className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 py-5 lg:pr-5 space-y-6">
          {/* DEPARTMENTS */}
          <div>
            <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              DEPARTMENTS
            </p>
            <div className="space-y-1">
              {access.visibleDepartments.map((dept) => {
                const isSelected = effectiveDepartmentId === dept.id;
                return (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => {
                      if (access.canAccessDepartment(dept.id)) {
                        setSelectedDepartmentId(dept.id);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#09090B] text-white'
                        : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    {dept.label}
                  </button>
                );
              })}
            </div>
            {!access.canAccessAllDepartments && (
              <p className="px-1 mt-2 text-[11px] text-zinc-400 leading-snug">
                Scoped to assigned department ({activeDeptDef.label}).
              </p>
            )}
          </div>

          {/* <DEPARTMENT> RESOURCES */}
          <div className="pt-5 border-t border-zinc-100">
            <p className="px-1 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
              {activeDeptDef.resourcesHeading}
            </p>
            <div className="space-y-1">
              {access.allowedResourceTabs.map((tab) => {
                const isSelected = effectiveResource === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedResource(tab.id)}
                    className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#09090B] text-white'
                        : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* MEMBERS Directory inside Left Sub-Sidebar when Members is active */}
          {effectiveResource === 'members' && (
            <div className="pt-5 border-t border-zinc-100">
              <div className="flex items-center justify-between px-1 mb-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  MEMBERS
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {filteredMembers.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMemberSearchOpen((prev) => !prev)}
                    title="Search department members"
                    aria-label="Search department members"
                    className="text-zinc-500 hover:text-black transition-colors cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {memberSearchOpen && (
                <div className="mb-2">
                  <input
                    type="text"
                    value={memberSearchQuery}
                    onChange={(e) => setMemberSearchQuery(e.target.value)}
                    placeholder="Filter members..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs text-black placeholder:text-zinc-400 focus:outline-none focus:border-black"
                  />
                </div>
              )}

              <div className="max-h-[220px] overflow-y-auto space-y-0.5 pr-1">
                {filteredMembers.length === 0 ? (
                  <p className="px-2 py-2 text-xs text-zinc-400">No matching members.</p>
                ) : (
                  filteredMembers.map((member) => {
                    const isActive =
                      effectiveResource === 'members' && selectedMember?.id === member.id;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          setSelectedResource('members');
                          setSelectedMemberId(member.id);
                        }}
                        className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-medium transition-colors truncate cursor-pointer ${
                          isActive
                            ? 'bg-[#09090B] text-white'
                            : 'text-zinc-700 hover:text-black hover:bg-zinc-100'
                        }`}
                      >
                        {member.name}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Detail Pane */}
        <div className="flex-1 min-w-0 py-6 lg:pl-8">
          {effectiveResource === 'analytics' ? (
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
                  <p className="mt-2 text-[11px] text-zinc-400">Across {analyticsSummary.memberCount} member(s)</p>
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
          ) : effectiveResource === 'playbook' ? (
            <div>
              {/* Playbook Header matching reference screenshot */}
              <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-black leading-tight">
                {playbookView.departmentLabel}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">{playbookView.pageSubtitle}</p>

              {/* Executive Handbook Card matching reference screenshot 1:1 */}
              <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-6">
                <h3 className="text-base sm:text-[17px] font-bold tracking-tight text-black">
                  {playbookView.handbookTitle}
                </h3>
                <p className="mt-1 text-xs text-zinc-500">{playbookView.handbookSubtitle}</p>

                <div className="mt-6 flex items-center justify-between gap-4 text-[11px] text-zinc-500">
                  <span className="font-medium text-zinc-600 truncate">
                    {playbookView.filename}
                  </span>
                  <span className="tabular-nums shrink-0">{playbookView.fileSizeLabel}</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleDownloadPlaybookPdf}
                    disabled={playbookDownloading}
                    className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {playbookDownloading ? 'Preparing PDF...' : 'Download PDF'}
                  </button>

                  {access.canManageResources && (
                    <div className="flex items-center gap-2">
                      <input
                        ref={playbookInputRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={handleUploadPlaybookPdf}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => playbookInputRef.current?.click()}
                        disabled={playbookUploading}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:border-black text-xs font-medium text-black transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {playbookUploading
                            ? 'Uploading...'
                            : playbookView.isCustomUploaded
                            ? 'Replace PDF'
                            : 'Upload PDF'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {playbookStatusNote && (
                  <p className="mt-3 text-xs text-zinc-600">{playbookStatusNote}</p>
                )}
              </div>
            </div>
          ) : effectiveResource === 'members' && selectedMember ? (
            <div>
              {/* Member Identity + Rank */}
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
                    DEPARTMENT RANK
                  </p>
                </div>
              </div>

              {/* Four Summary Metric Cards matching reference layout */}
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
                  <p className="mt-2 text-[11px] text-zinc-400">
                    {selectedMember.presentDays} present days
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 bg-white">
                  <p className="text-[11px] font-medium text-zinc-500">Accepted work</p>
                  <p className="mt-2 text-2xl font-bold text-black tabular-nums leading-none">
                    {selectedMember.acceptedWorkDays}
                  </p>
                  <p className="mt-2 text-[11px] text-zinc-400">Days with accepted evidence</p>
                </div>
              </div>

              {/* Manager / Last Active / Contact Block */}
              <div className="mt-6 pt-5 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-8">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    MANAGER
                  </p>
                  <p className="mt-1 text-xs font-medium text-zinc-800">
                    {selectedMember.managerName}
                  </p>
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
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-black">
                    {activeDeptDef.label} · {activeResourceLabel}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">{activeDeptDef.description}</p>
                </div>

                {effectiveDepartmentId === 'operations' && effectiveResource === 'projects' && (
                  <button
                    type="button"
                    onClick={() => onNavigateSection('training')}
                    className="px-3.5 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
                  >
                    Open Corpus Generator
                  </button>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
                {activeResourceItems.length === 0 ? (
                  <div className="p-6 text-xs text-zinc-500">
                    No {activeResourceLabel.toLowerCase()} records available in your current scope.
                  </div>
                ) : (
                  activeResourceItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-black">{item.title}</p>
                        <p className="text-xs text-zinc-500 mt-1 leading-relaxed">{item.summary}</p>
                        <p className="text-[11px] text-zinc-400 mt-2">
                          Owner: {item.ownerName} · Updated: {item.updatedLabel}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-semibold text-black self-start sm:self-auto shrink-0">
                        {item.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const SupportSection: React.FC<{ onNavigateSection: (s: WorkspaceSection) => void }> = ({
  onNavigateSection,
}) => {
  const guides = [
    {
      title: 'Corpus Archive Packaging (.zip)',
      detail:
        'Upload valid .zip archives via Training → Corpus Generator. Multiple ZIPs can be selected at once without filename restrictions.',
    },
    {
      title: 'Canonical Disk Serial (1..N) & Contributor Index (1..K)',
      detail:
        'Uploads normalize automatically onto canonical disk serial names and compact gaplessly whenever rows are removed.',
    },
    {
      title: 'Prompt R12.1 Reference Specification',
      detail:
        'Download the official Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md specification (r12.1-zip/1 format & Addendum rules).',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-black shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Support
            </span>
          </div>
          <h1 className="mt-1 text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Documentation & Support
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Operational guides, specification downloads, and corpus workflow instructions.
          </p>
        </div>

        <a
          href="/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
          download="Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download Prompt R12.1 (.md)</span>
        </a>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {guides.map((guide) => (
          <div key={guide.title} className="p-5 rounded-2xl border border-zinc-200 bg-white space-y-2">
            <h2 className="text-sm font-bold text-black">{guide.title}</h2>
            <p className="text-xs text-zinc-600 leading-relaxed">{guide.detail}</p>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl border border-zinc-200 bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-black">Need to submit a corpus archive right now?</p>
          <p className="text-xs text-zinc-500 mt-0.5">
            Open Training to launch the Corpus Generator uploader and queue inspector.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="px-4 py-2 rounded-lg border border-zinc-300 bg-white hover:border-black text-xs font-semibold text-black cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          Go to Training
        </button>
      </div>
    </div>
  );
};

export const AgentSection: React.FC<{
  isAdmin: boolean;
  onNavigateSection: (s: WorkspaceSection) => void;
}> = ({ isAdmin, onNavigateSection }) => {
  const capabilities = [
    {
      title: 'Canonical Storage Renamer',
      status: 'Active',
      detail: 'Normalizes uploaded archives onto gapless 1..N disk serial filenames automatically.',
    },
    {
      title: '1M-Scale SWR Snapshot Sync',
      status: 'Active',
      detail: 'Maintains instant cached dashboard state with delta keyset synchronization.',
    },
    {
      title: 'CLI API Key Provisioning',
      status: isAdmin ? 'Admin Ready' : 'Admin Only',
      detail:
        'Scoped SHA-256 CLI tokens for automated training downloaders live inside Training → Corpus Generator.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-black">
            Agent & Automation
          </h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Background reconciliation workers, CLI automation access, and pipeline guards.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSection('training')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>{isAdmin ? 'Manage CLI Keys in Training' : 'Open Training'}</span>
        </button>
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white divide-y divide-zinc-100">
        {capabilities.map((cap) => (
          <div key={cap.title} className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-black">{cap.title}</p>
              <p className="text-xs text-zinc-500 mt-0.5">{cap.detail}</p>
            </div>
            <span className="px-2.5 py-1 rounded-md border border-zinc-200 bg-[#FAFAFA] text-[11px] font-semibold text-black self-start sm:self-auto shrink-0">
              {cap.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
