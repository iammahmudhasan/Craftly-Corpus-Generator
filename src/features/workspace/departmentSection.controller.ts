import { useEffect, useMemo, useRef, useState } from 'react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  buildDepartmentAnalytics,
  buildDepartmentHandbookPdfBytes,
  buildDepartmentMembersForView,
  buildDepartmentPlaybookView,
  buildDepartmentResourcesForView,
  getDepartmentDefinition,
  resolveDepartmentAccess,
  type DepartmentId,
  type DepartmentResourceItem,
  type DepartmentResourceType,
  type LiveDepartmentMemberRow,
  type LiveDepartmentPlaybookRow,
} from '../../lib/workspaceDepartments';
import type { WorkspaceUploadSummaryRow } from '../../lib/workspaceNav';
import type { UserProfile } from '../../types/database';
import {
  downloadDepartmentPlaybookBlob,
  fetchDepartmentMembersRpc,
  fetchDepartmentPlaybookRow,
  fetchDepartmentResourcesList,
  triggerDepartmentBlobDownload,
  uploadDepartmentPlaybookPdfRecord,
} from './departmentSection.service';

export interface UseDepartmentSectionControllerParams {
  rows: WorkspaceUploadSummaryRow[];
  isAdmin: boolean;
  displayName: string;
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
}

export function useDepartmentSectionController({
  rows,
  isAdmin,
  displayName,
  userId,
  userEmail,
  profile,
}: UseDepartmentSectionControllerParams) {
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
      const [membersData, resourcesData, playbookData] = await Promise.all([
        fetchDepartmentMembersRpc(effectiveDepartmentId),
        fetchDepartmentResourcesList(effectiveDepartmentId),
        fetchDepartmentPlaybookRow(effectiveDepartmentId),
      ]);
      if (cancelled) return;
      setLiveMembers(membersData);
      setLiveResources(resourcesData);
      setLivePlaybook(playbookData);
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
      (m) => m.name.toLowerCase().includes(q) || m.positionTitle.toLowerCase().includes(q)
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

  const handleDownloadPlaybookPdf = async () => {
    if (playbookDownloading) return;
    setPlaybookDownloading(true);
    setPlaybookStatusNote(null);

    try {
      if (playbookView.storagePath && isSupabaseConfigured) {
        const downloadedBlob = await downloadDepartmentPlaybookBlob(playbookView.storagePath);
        if (downloadedBlob) {
          triggerDepartmentBlobDownload(downloadedBlob, playbookView.filename);
          return;
        }
      }

      const fallbackBytes = buildDepartmentHandbookPdfBytes(effectiveDepartmentId);
      const fallbackCopy = new Uint8Array(fallbackBytes.length);
      fallbackCopy.set(fallbackBytes);
      triggerDepartmentBlobDownload(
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

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setPlaybookStatusNote('Please select a valid .PDF document.');
      return;
    }

    setPlaybookUploading(true);
    setPlaybookStatusNote(null);

    try {
      const nextRow = await uploadDepartmentPlaybookPdfRecord({
        departmentId: effectiveDepartmentId,
        deptLabel: activeDeptDef.label,
        userId,
        file,
      });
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

  return {
    access,
    effectiveDepartmentId,
    setSelectedDepartmentId,
    activeDeptDef,
    effectiveResource,
    setSelectedResource,
    memberSearchOpen,
    toggleMemberSearch: () => setMemberSearchOpen((prev) => !prev),
    memberSearchQuery,
    setMemberSearchQuery,
    filteredMembers,
    selectedMember,
    selectMember: (memberId: string) => {
      setSelectedResource('members');
      setSelectedMemberId(memberId);
    },
    activeResourceItems,
    activeResourceLabel,
    playbookView,
    analyticsSummary,
    playbookDownloading,
    playbookUploading,
    playbookStatusNote,
    playbookInputRef,
    handleDownloadPlaybookPdf,
    handleUploadPlaybookPdf,
  };
}
