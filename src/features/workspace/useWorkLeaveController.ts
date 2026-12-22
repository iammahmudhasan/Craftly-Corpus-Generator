import { useState } from 'react';
import type { DepartmentId } from '../../lib/workspaceDepartments';
import {
  validateLeaveRequest,
  type WorkLeaveRequestRecord,
  type WorkLeaveType,
} from '../../lib/workspaceWork';
import {
  applyLeaveStatusUpdate,
  buildLocalLeaveRequestRecord,
  generateWorkRecordId,
} from './workSection.model';
import { persistWorkLeaveRequest, persistWorkLeaveStatusUpdate } from './workSection.service';
import type { WorkSectionBanner } from './workSection.types';
import type { ListChange } from './workspaceFormats';

export interface UseWorkLeaveControllerParams {
  todayKey: string;
  userId?: string | null;
  displayName: string;
  departmentId: DepartmentId;
  leaveRequests: WorkLeaveRequestRecord[];
  onWorkLeavesChange?: ListChange<WorkLeaveRequestRecord>;
}

export function useWorkLeaveController({
  todayKey,
  userId,
  displayName,
  departmentId,
  leaveRequests,
  onWorkLeavesChange,
}: UseWorkLeaveControllerParams) {
  const [leaveType, setLeaveType] = useState<WorkLeaveType>('casual');
  const [leaveStartDate, setLeaveStartDate] = useState(todayKey);
  const [leaveEndDate, setLeaveEndDate] = useState(todayKey);
  const [leaveReason, setLeaveReason] = useState('');
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [leaveBanner, setLeaveBanner] = useState<WorkSectionBanner | null>(null);
  const [updatingLeaveId, setUpdatingLeaveId] = useState<string | null>(null);

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingLeave) return;
    setLeaveBanner(null);

    const validationError = validateLeaveRequest({
      startDate: leaveStartDate,
      endDate: leaveEndDate,
      reason: leaveReason,
      existing: leaveRequests.filter((r) => r.requester_id === userId),
    });
    if (validationError) {
      setLeaveBanner({ kind: 'err', text: validationError });
      return;
    }

    setSubmittingLeave(true);
    const nowIso = new Date().toISOString();
    const localId = generateWorkRecordId('leave');
    const trimmedReason = leaveReason.trim();
    const localLeave = buildLocalLeaveRequestRecord({
      localId,
      userId,
      displayName,
      departmentId,
      leaveType,
      startDate: leaveStartDate,
      endDate: leaveEndDate,
      trimmedReason,
      nowIso,
    });

    try {
      const persisted = await persistWorkLeaveRequest({
        localLeave,
        userId,
        displayName,
        departmentId,
        leaveType,
        leaveStartDate,
        leaveEndDate,
        trimmedReason,
      });

      onWorkLeavesChange?.((current) => [persisted, ...current]);
      setLeaveReason('');
      setLeaveBanner({ kind: 'ok', text: 'Sent. You get a notification when it is decided.' });
    } catch (err) {
      setLeaveBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit leave request.',
      });
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleUpdateLeaveStatus = async (
    leaveId: string,
    nextStatus: 'approved' | 'declined' | 'cancelled'
  ) => {
    setUpdatingLeaveId(leaveId);
    setLeaveBanner(null);
    const nowIso = new Date().toISOString();
    try {
      await persistWorkLeaveStatusUpdate({ leaveId, nextStatus, userId, nowIso });
      onWorkLeavesChange?.((current) => applyLeaveStatusUpdate(current, leaveId, nextStatus, userId, nowIso));
    } catch (err) {
      setLeaveBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to update leave status.',
      });
    } finally {
      setUpdatingLeaveId(null);
    }
  };

  return {
    leaveType,
    setLeaveType,
    leaveStartDate,
    /** The end follows the start, so the range is never upside down. */
    setLeaveStartDate: (next: string) => {
      setLeaveStartDate(next);
      if (leaveEndDate < next) setLeaveEndDate(next);
      setLeaveBanner(null);
    },
    leaveEndDate,
    setLeaveEndDate: (next: string) => {
      setLeaveEndDate(next);
      setLeaveBanner(null);
    },
    leaveReason,
    setLeaveReason: (next: string) => {
      setLeaveReason(next);
      if (leaveBanner) setLeaveBanner(null);
    },
    submittingLeave,
    leaveBanner,
    updatingLeaveId,
    handleSubmitLeave,
    handleUpdateLeaveStatus,
  };
}
