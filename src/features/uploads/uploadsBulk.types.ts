export type BulkActionMode =
  | 'trash'
  | 'restore'
  | 'delete'
  | 'to_quality_check'
  | 'mark_quality_passed'
  | 'mark_needs_fix'
  | 'move_qc_to_active'
  | 'to_training'
  | 'mark_completed'
  | 'return_to_active'
  | null;

export interface BulkActionToolbarLabels {
  moveToTrashLabel: string;
  formatRestoreLabel: (count: number) => string;
  deletePermanentlyLabel: string;
  sendToTrainingLabel: string;
  markCompletedLabel: string;
  returnToActiveLabel: string;
  sendToQualityCheckLabel: string;
  markQualityPassedLabel: string;
  moveToActiveLabel: string;
}

export const DEFAULT_BULK_TOOLBAR_LABELS: BulkActionToolbarLabels = {
  moveToTrashLabel: 'Move to Trash',
  formatRestoreLabel: (count: number) => `Restore (${count})`,
  deletePermanentlyLabel: 'Delete Permanently',
  sendToTrainingLabel: 'Send to Training',
  markCompletedLabel: 'Mark Completed',
  returnToActiveLabel: 'Return to Active',
  sendToQualityCheckLabel: 'Send to Quality Check',
  markQualityPassedLabel: 'Mark Quality Passed',
  moveToActiveLabel: 'Move to Active',
};

export function formatBulkProgressLabel(
  mode: BulkActionMode,
  processed: number,
  total: number,
  isCancelling: boolean
): string {
  if (isCancelling) {
    return `Cancelling after current batch (${processed} / ${total})...`;
  }
  switch (mode) {
    case 'to_quality_check':
      return `Sending ${processed} / ${total} to Quality Check...`;
    case 'mark_quality_passed':
      return `Marking ${processed} / ${total} as Quality Passed...`;
    case 'mark_needs_fix':
      return `Updating Quality status for ${processed} / ${total}...`;
    case 'move_qc_to_active':
      return `Moving ${processed} / ${total} back to Active Corpus...`;
    case 'to_training':
      return `Sending ${processed} / ${total} to Training Queue...`;
    case 'mark_completed':
      return `Marking ${processed} / ${total} as Completed...`;
    case 'return_to_active':
      return `Returning ${processed} / ${total} to Active Corpus...`;
    case 'trash':
      return `Moving ${processed} / ${total} to Trash...`;
    case 'restore':
      return `Restoring ${processed} / ${total} to Active Corpus...`;
    default:
      return `Deleting ${processed} / ${total} from Storage & Database...`;
  }
}
