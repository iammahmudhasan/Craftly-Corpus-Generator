import type { DepartmentId } from '../../types/database';
import { getDepartmentDefinition } from './departments.model';
import type {
  DepartmentPlaybookView,
  LiveDepartmentPlaybookRow,
} from './departments.types';

function formatPlaybookFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '38.1 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapePdfText(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

/** Build the normalized storage path for a department executive handbook PDF. */
export function buildDepartmentPlaybookStoragePath(
  departmentId: DepartmentId,
  filename: string
): string {
  const safeBase =
    filename
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || `${departmentId}-Executive.pdf`;
  const normalized = safeBase.toLowerCase().endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  return `${departmentId}/${normalized}`;
}

/** Generate a single-page valid PDF handbook fallback for any department. */
export function buildDepartmentHandbookPdfBytes(departmentId: DepartmentId): Uint8Array {
  const dept = getDepartmentDefinition(departmentId);
  const lines = [
    `Craftly Workspace - ${dept.label} Executive Handbook`,
    `Workspace product manual for ${dept.label} executives.`,
    `Department Lead Title: ${dept.leadTitle}`,
    `Scope: ${dept.description}`,
    `Review Cadence: 14-day attendance & verified work evidence.`,
    `Resource Views: Analytics, Members, Projects, Applicants, Playbook, Blockers.`,
    `Permissions: CEO has visibility across all 5 departments; department members work within assigned scope.`,
  ];

  const textOps = lines
    .map((line, index) => {
      const y = 740 - index * 24;
      const fontSize = index === 0 ? 15 : 11;
      return `BT /F1 ${fontSize} Tf 54 ${y} Td (${escapePdfText(line)}) Tj ET`;
    })
    .join('\n');

  const contentStream = `${textOps}\n`;
  const encoder = new TextEncoder();

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${encoder.encode(contentStream).length} >>\nstream\n${contentStream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(pdf);
}

/** Resolve view metadata for a department playbook, preferring uploaded DB overrides. */
export function buildDepartmentPlaybookView(options: {
  departmentId: DepartmentId;
  livePlaybook?: LiveDepartmentPlaybookRow | null;
  pageSubtitle?: string;
}): DepartmentPlaybookView {
  const dept = getDepartmentDefinition(options.departmentId);
  const generatedBytes = buildDepartmentHandbookPdfBytes(options.departmentId).length;
  const live =
    options.livePlaybook && options.livePlaybook.department_id === options.departmentId
      ? options.livePlaybook
      : null;

  const handbookTitle =
    (live?.title && live.title.trim()) || `${dept.label} Executive Handbook`;
  const handbookSubtitle =
    (live?.subtitle && live.subtitle.trim()) ||
    `Workspace product manual for ${dept.label} executives.`;
  const filename =
    (live?.filename && live.filename.trim()) || `${dept.label} Department - Executive.PDF`;
  const fileSizeBytes =
    typeof live?.file_size_bytes === 'number' && live.file_size_bytes > 0
      ? live.file_size_bytes
      : generatedBytes;

  return {
    departmentId: options.departmentId,
    departmentLabel: dept.label,
    pageSubtitle:
      options.pageSubtitle ?? 'Department operating guidance and field resources.',
    handbookTitle,
    handbookSubtitle,
    filename,
    fileSizeBytes,
    fileSizeLabel: formatPlaybookFileSize(fileSizeBytes),
    storagePath: live?.storage_path?.trim() || null,
    isCustomUploaded: Boolean(live?.storage_path?.trim()),
  };
}
