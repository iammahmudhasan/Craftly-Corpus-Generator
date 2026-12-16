import type { TrainingStatus, UploadStatus } from '../../types/database';

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

export const VIRTUALIZE_THRESHOLD = 60;
export const ROW_OVERSCAN = 8;

export function formatUploadTimestamp(iso: string): { dateLabel: string; timeLabel: string } {
  const d = new Date(iso);
  return {
    dateLabel: DATE_FORMATTER.format(d),
    timeLabel: TIME_FORMATTER.format(d),
  };
}

export type RowStatusChoice = 'queued' | 'in_training' | 'completed' | 'failed';

export const ROW_STATUS_OPTIONS: {
  value: RowStatusChoice;
  label: string;
  hint: string;
}[] = [
  { value: 'queued', label: 'Queued', hint: 'Active intake queue' },
  { value: 'in_training', label: 'In Training', hint: 'Staged for training' },
  { value: 'completed', label: 'Completed', hint: 'Training finished' },
  { value: 'failed', label: 'Failed', hint: 'Excluded & failed' },
];

export function resolveRowStatusChoice(
  status: UploadStatus,
  trainingStatus?: TrainingStatus
): RowStatusChoice {
  if (status === 'failed') return 'failed';
  if (trainingStatus === 'in_training' || status === 'processing') return 'in_training';
  if (trainingStatus === 'completed' || status === 'completed') return 'completed';
  return 'queued';
}

/**
 * Phone card layout for a table row. Grid areas only take effect below md, where the row is
 * display:grid; at md+ the row is a normal table row and these styles are ignored.
 */
export function phoneCardLayout(
  hasCheckbox: boolean,
  hasContributor: boolean
): { gridTemplateColumns: string; gridTemplateAreas: string } {
  const lead = hasCheckbox ? "'check " : "'";
  const pad = hasCheckbox ? "'. " : "'";
  const rows = [`${lead}file status'`];
  if (hasContributor) rows.push(`${pad}who who'`);
  rows.push(`${pad}act act'`);
  return {
    gridTemplateColumns: hasCheckbox ? 'auto minmax(0, 1fr) auto' : 'minmax(0, 1fr) auto',
    gridTemplateAreas: rows.join(' '),
  };
}
