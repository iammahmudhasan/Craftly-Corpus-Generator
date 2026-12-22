export type ReportKind = 'bug_report' | 'feature_request';
export type ReportPriority = 'low' | 'medium' | 'high' | 'critical';
export type ReportStatus = 'open' | 'in_review' | 'planned' | 'in_progress' | 'resolved' | 'closed';

/** One row of workspace_feedback. What was written and the screenshots are loaded when it is opened. */
export interface ReportRow {
  id: string;
  kind: ReportKind;
  title: string;
  area: string;
  priority: ReportPriority;
  status: ReportStatus;
  admin_note: string | null;
  shots: number;
  submitted_by: string;
  submitter_name: string;
  submitter_role_title: string;
  reviewed_at: string | null;
  created_at: string;
}

export interface ReportSection {
  label: string;
  text: string;
}

export interface OpenedReport {
  /** Null when it was deleted because the report is fixed. */
  report: { sections: ReportSection[]; context: ReportSection[] } | null;
  shots: string[];
}

export interface Draft {
  kind: ReportKind;
  title: string;
  area: string;
  priority: ReportPriority;
  answers: Record<string, string>;
}

export interface Shot {
  id: string;
  blob: Blob;
  url: string;
}
