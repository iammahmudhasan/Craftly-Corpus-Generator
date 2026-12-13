export type UploadDiagnosticStatus = 'open' | 'resolved' | 'ignored';
export type UploadDiagnosticSource = 'web' | 'cli' | 'server';
export type UploadDiagnosticStage =
  | 'prepare'
  | 'preflight'
  | 'storage'
  | 'db_commit'
  | 'finalize'
  | 'cli_upload';

export interface UploadDiagnosticSample {
  file_name: string;
  file_size_bytes: number | null;
  file_sha256: string | null;
  batch_id: string | null;
  case_id: string | null;
  reason: string;
}

export interface UploadDiagnosticRow {
  id: string;
  fingerprint: string;
  user_id: string;
  contributor_name: string;
  contributor_email: string | null;
  source: UploadDiagnosticSource;
  stage: UploadDiagnosticStage;
  error_code: string | null;
  file_name: string;
  file_size_bytes: number | null;
  file_sha256: string | null;
  batch_id: string | null;
  case_id: string | null;
  error_message: string;
  failed_count: number;
  occurrence_count: number;
  sample_items: UploadDiagnosticSample[];
  diagnostics: Record<string, unknown>;
  status: UploadDiagnosticStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface GroupedFailurePayload {
  groupKey: string;
  source: UploadDiagnosticSource;
  stage: UploadDiagnosticStage;
  errorCode: string;
  fileName: string;
  fileSizeBytes: number | null;
  fileSha256: string | null;
  batchId: string | null;
  caseId: string | null;
  errorMessage: string;
  failedCount: number;
  sampleItems: UploadDiagnosticSample[];
  itemKeys: string[];
  diagnostics: Record<string, unknown>;
}
