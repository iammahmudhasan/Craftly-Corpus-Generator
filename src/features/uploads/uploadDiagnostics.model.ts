import { currentBuildId } from '../appUpdate';
import type { QueueItem } from './uploadZone.types';
import type {
  GroupedFailurePayload,
  UploadDiagnosticRow,
  UploadDiagnosticSample,
  UploadDiagnosticStage,
} from './uploadDiagnostics.types';

const SECRET_TOKEN_PATTERNS: Array<[RegExp, string]> = [
  [/\bcfk_live_[A-Za-z0-9_-]{8,}\b/g, 'cfk_live_[REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, '[JWT_REDACTED]'],
  [/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]'],
  [/\b(sb_publishable|sb_secret|sbp)_[A-Za-z0-9_-]{8,}\b/g, '$1_[REDACTED]'],
];

/** Redact tokens or bearer strings before sending or copying upload diagnostics. */
export function redactUploadDiagnosticText(raw: string): string {
  let out = String(raw || '');
  for (const [pattern, replacement] of SECRET_TOKEN_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out.trim();
}

/** Infer the failing pipeline stage from a QueueItem error reason. */
export function classifyFailureStage(reason: string): UploadDiagnosticStage {
  const lower = String(reason || '').toLowerCase();
  if (lower.includes('storage upload') || lower.includes('staged storage') || lower.includes('bucket')) {
    return 'storage';
  }
  if (lower.includes('atomic commit') || lower.includes('rpc') || lower.includes('database') || lower.includes('postgres')) {
    return 'db_commit';
  }
  if (lower.includes('finalize') || lower.includes('publish') || lower.includes('screen')) {
    return 'finalize';
  }
  if (lower.includes('invalid zip') || lower.includes('corrupt') || lower.includes('failed to read')) {
    return 'prepare';
  }
  return 'preflight';
}

/** The database's answer to a ZIP whose cases repeat one wording (ADR 0019). */
export const isTemplatedRefusal = (reason: string | undefined): boolean => Boolean(reason?.startsWith('Templated cases'));

/**
 * Classify recurring R12/upload failures into a short stable error code. A combined
 * reason ("A | B | C") is classified by its first part, so one message gets one code.
 */
export function classifyFailureCode(reason: string): string {
  const lower = String(reason || '').split('|')[0].toLowerCase();
  if (isTemplatedRefusal(reason)) return 'templated_cases';
  if (lower.includes('review.verdict is')) return 'needs_fix_verdict';
  if (lower.includes('human review object') || /\breview\.(reviewer|date|verdict)\b/.test(lower)) return 'review_record_invalid';
  if (lower.includes('must be an array (evidence grounding layer)')) return 'grounding_not_array';
  if (lower.includes('library exhibit')) return 'library_exhibit_missing';
  if (lower.includes('execution_receipt') || lower.includes('calc receipt error') || lower.includes('calc expression')) return 'tool_receipt_mismatch';
  if (lower.includes('template flood') || lower.includes('saturated old distractor')) return 'repetitive_template';
  if (lower.includes('target_mix_tag')) return 'manifest_field_missing';
  if (
    lower.startsWith('batch must include') ||
    lower.startsWith('source judgement') ||
    lower.startsWith('coding drift') ||
    lower.startsWith('justified-decline')
  ) {
    return 'batch_mix';
  }
  if (lower.includes('obligations[')) return 'obligations_invalid';
  if (lower.includes('trivial standalone calc')) return 'trivial_tool_calc';
  if (lower.includes('compresses ') && lower.includes('>=5x')) return 'synthetic_filler_compression';
  if (lower.includes('multi-turn deficit')) return 'multi_turn_deficit';
  if (lower.includes('documents.create') && lower.includes('deliverable')) return 'deliverable_citation';
  if (lower.includes('must name real drafting tool')) return 'placeholder_tool_name';
  if (lower.includes('rights_status')) return 'rights_status_missing';
  if (lower.includes('not traceable to exhibits')) return 'untraced_number';
  if (lower.includes('requires >=3 ordered slides') || lower.includes('lacks >=3 slides')) return 'missing_slides';
  if (lower.includes('missing required element')) return 'missing_required_element';
  if (lower.includes('contains forbidden')) return 'forbidden_phrase';
  if (lower.includes('requires entry in conflicts[]')) return 'missing_conflicts';
  if (lower.includes('author') && lower.includes('attribution')) return 'ai_attribution_leak';
  if (lower.includes('answer_span')) return 'answer_span_invalid';
  if (lower.includes('a quote must be a slice of the exhibit')) return 'quote_source_binary';
  if (lower.includes('companion') && lower.includes('.csv')) return 'csv_companion_mismatch';
  if (lower.includes('check.contains')) return 'check_contains_missing';
  if (lower.includes('must pair with skill')) return 'approach_skill_mismatch';
  if (lower.includes('library doc_id') || lower.startsWith('library/')) return 'library_index_invalid';
  if (lower.startsWith('manifest.json')) return 'manifest_field_missing';
  if (lower.includes('duplicate')) return 'duplicate_detected';
  // A rule message about one case may quote a "timeout" from its own text; that is not a network failure.
  if (!/^\s*case\s/.test(lower) && (lower.includes('timed out') || lower.includes('timeout'))) return 'network_timeout';
  if (lower.includes('session expired')) return 'session_expired';
  if (lower.includes('zip')) return 'zip_validation_error';
  return 'upload_failure';
}

export function extractCaseIdFromReason(reason: string): string | null {
  const m = String(reason || '').match(/\b(?:Case\s+)?(r[a-f0-9]{4,8}-\d{4})\b/i);
  return m?.[1] ? m[1].toLowerCase() : null;
}

function normalizeReasonBucket(reason: string): string {
  return redactUploadDiagnosticText(reason)
    .split('|')[0]
    .toLowerCase()
    .replace(/\bcase\s+[a-z0-9._-]+-\d{4}(?:\/[a-z0-9._-]+)?\b/gi, 'case <case_id>')
    .replace(/\b[a-f0-9]{4,8}-\d{4}\b/gi, '<case_id>')
    .replace(/\b\d+(?:\.\d+)?x\b/g, '<N>x')
    .replace(/\b\d+\s*\/\s*\d+\b/g, '<n>/<total>')
    .replace(/^templated cases:.*/, 'templated cases')
    .replace(/\bmin\s+\d+\b/g, 'min <n>')
    .replace(/"[^"\n]{1,64}"/g, '"<val>"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

/** Deterministic client fingerprint used when falling back to direct RLS table insert. */
export async function computeClientDiagnosticFingerprint(
  stage: string,
  errorCode: string,
  reason: string
): Promise<string> {
  const canonical = `${stage}|${errorCode}|${normalizeReasonBucket(reason)}`;
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(canonical)
    );
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  }
  return `${stage}-${errorCode}`.slice(0, 64);
}

/**
 * Group failed queue items by `(stage, errorCode, normalizedReason)` so a 20-file
 * validation rejection emits one deduplicated batch report instead of 20 spam rows.
 */
const IGNORED_NOISE_REASONS = new Set(['Invalid format (.zip only)']);

export function groupFailedQueueItems(
  items: QueueItem[],
  reportedKeys: Set<string>,
  epochKey = '0'
): GroupedFailurePayload[] {
  const buckets = new Map<string, GroupedFailurePayload>();

  for (const item of items) {
    // Templated work is refused inside the commit, as a skip; it is a rule rejection like the others.
    const templated = item.status === 'skipped_duplicate' && isTemplatedRefusal(item.reason);
    if (item.status !== 'failed' && !templated) continue;
    const rawReason = redactUploadDiagnosticText(item.reason || 'Upload failed');
    if (IGNORED_NOISE_REASONS.has(rawReason)) continue;
    const itemKey = `${epochKey}:${item.id}:${rawReason.slice(0, 140)}`;
    if (reportedKeys.has(itemKey)) continue;

    const stage = classifyFailureStage(rawReason);
    const errorCode = classifyFailureCode(rawReason);
    // 'content': the upload rules refused the ZIP and the contributor saw why; 'system': something broke.
    const kind = item.failureKind ?? (templated ? 'content' : 'system');
    const normBucket = `${stage}|${errorCode}|${kind}|${item.checker ?? ''}|${normalizeReasonBucket(rawReason)}`;
    const caseId = extractCaseIdFromReason(rawReason) ?? item.v21CaseIds?.[0] ?? null;

    const sample: UploadDiagnosticSample = {
      file_name: item.file.name,
      file_size_bytes: item.file.size,
      file_sha256: item.sha256 ?? null,
      batch_id: item.v21BatchId ?? item.batchId ?? null,
      case_id: caseId,
      reason: rawReason.slice(0, 500),
    };

    const existing = buckets.get(normBucket);
    if (existing) {
      existing.failedCount += 1;
      existing.itemKeys.push(itemKey);
      if (existing.sampleItems.length < 8) {
        existing.sampleItems.push(sample);
      }
      continue;
    }

    buckets.set(normBucket, {
      groupKey: normBucket,
      source: 'web',
      stage,
      errorCode,
      fileName: item.file.name,
      fileSizeBytes: item.file.size,
      fileSha256: item.sha256 ?? null,
      batchId: item.v21BatchId ?? item.batchId ?? null,
      caseId,
      errorMessage: rawReason.slice(0, 4000),
      failedCount: 1,
      sampleItems: [sample],
      itemKeys: [itemKey],
      diagnostics: {
        kind,
        format_version: item.formatVersion ?? null,
        checker: item.checker ?? null,
        client_platform: typeof navigator !== 'undefined' ? navigator.platform : null,
        // Which build checked the file, so a report from a stale tab can be told apart.
        app_build: currentBuildId() || null,
      },
    });
  }

  return Array.from(buckets.values());
}

/** Build a clean Markdown summary ready to paste into chat/Codex to fix the rule or prompt. */
export function formatDiagnosisForClipboard(row: UploadDiagnosticRow): string {
  const lines: string[] = [
    `### Upload Failure Diagnosis`,
    `- **Contributor:** ${row.contributor_name}${row.contributor_email ? ` (${row.contributor_email})` : ''}`,
    `- **Source / Stage:** \`${row.source}\` / \`${row.stage}\`${row.error_code ? ` (\`${row.error_code}\`)` : ''}`,
    `- **Occurrences / Failed Files:** ${row.occurrence_count} burst(s), ${row.failed_count} file(s)`,
    `- **Latest File:** \`${row.file_name}\`${row.batch_id ? ` | **Batch:** \`${row.batch_id}\`` : ''}${row.case_id ? ` | **Case:** \`${row.case_id}\`` : ''}`,
    `- **Last Seen:** ${row.last_seen_at}`,
    `- **Error:** \`${redactUploadDiagnosticText(row.error_message)}\``,
  ];

  if (Array.isArray(row.sample_items) && row.sample_items.length > 0) {
    lines.push('- **Sample Failures:**');
    for (const s of row.sample_items.slice(0, 6)) {
      const meta = [s.batch_id ? `batch=${s.batch_id}` : '', s.case_id ? `case=${s.case_id}` : '']
        .filter(Boolean)
        .join(', ');
      lines.push(`  - \`${s.file_name}\`${meta ? ` (${meta})` : ''}: ${redactUploadDiagnosticText(s.reason)}`);
    }
  }

  if (row.diagnostics && Object.keys(row.diagnostics).length > 0) {
    lines.push(`- **Context:** \`${JSON.stringify(row.diagnostics)}\``);
  }

  return lines.join('\n');
}
