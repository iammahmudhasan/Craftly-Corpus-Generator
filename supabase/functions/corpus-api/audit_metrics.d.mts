export interface AuditArchiveMeta {
  id?: string | null;
  corpus_seq?: number | null;
  batch_id?: string | null;
  original_filename?: string | null;
  contributor_name?: string | null;
  contributor_email?: string | null;
  uploaded_by?: string | null;
  file_size_bytes?: number;
  created_at?: string | null;
}

export interface InspectedArchive {
  ok: boolean;
  error: string | null;
  meta: AuditArchiveMeta;
  member_count: number;
  member_names: string[];
  has_v21_structure: boolean;
  record_count: number;
  valid_record_count: number;
  malformed_line_count: number;
  avg_record_chars: number;
  min_record_chars: number;
  max_record_chars: number;
  exact_duplicate_count: number;
  unique_prefix_count: number;
  vocabulary_ttr: number;
  records: unknown[];
  sample_records: unknown[];
}

export function normalizeAuditText(raw: string): string;
export function parseZipMembers(rawInput: Uint8Array | ArrayBuffer): Promise<Map<string, Uint8Array>>;
export function inspectArchiveBytes(
  rawBytes: Uint8Array | ArrayBuffer,
  meta?: AuditArchiveMeta,
  options?: { sampleLimit?: number }
): Promise<InspectedArchive>;
export function summarizeArchiveGroup(
  inspectedArchives: InspectedArchive[],
  options?: { sampleLimit?: number }
): Record<string, unknown>;
export function compareArchiveGroups(
  targetInspected: InspectedArchive[],
  baselineInspected: InspectedArchive[],
  options?: { sampleLimit?: number }
): Record<string, unknown>;
