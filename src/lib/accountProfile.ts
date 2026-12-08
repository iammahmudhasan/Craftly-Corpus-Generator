import type { DepartmentId } from '../types/database';

export type SecurityCredentialActionId =
  | 'legal_agreement'
  | 'reissue_private_key'
  | 'decentralized_node'
  | 'download_mobile'
  | 'invitation'
  | 'department_shift';

export interface SecurityCredentialRowItem {
  id: SecurityCredentialActionId;
  title: string;
  subtitle: string;
}

export const SECURITY_CREDENTIAL_ROWS: readonly SecurityCredentialRowItem[] = [
  {
    id: 'legal_agreement',
    title: 'Legal Agreement Paper',
    subtitle: 'View your signed People of Craftly agreement parameters.',
  },
  {
    id: 'reissue_private_key',
    title: 'Reissue Private Key',
    subtitle: 'Generate a completely new private-key.json. This instantly revokes access for your older key files.',
  },
  {
    id: 'decentralized_node',
    title: 'Decentralized Node',
    subtitle: "Enable, monitor, or opt out of this desktop's Workspace inference node.",
  },
  {
    id: 'download_mobile',
    title: 'Download Workspace Mobile',
    subtitle: 'Download Workspace mobile app for Android.',
  },
  {
    id: 'invitation',
    title: 'Invitation',
    subtitle: 'Share your personal link and follow verified recruitment activity.',
  },
  {
    id: 'department_shift',
    title: 'Department Shift',
    subtitle: 'Request a department change and follow its approval status.',
  },
] as const;

export interface ReissuedPrivateKeyRecord {
  version: '1.0';
  keyId: string;
  fingerprintSha256: string;
  issuedAt: string;
  ownerName: string;
  ownerEmail: string;
  department: DepartmentId;
  positionTitle: string;
  revokesPriorKeys: true;
  secretKeyBase64Url: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  return Buffer.from(bytes).toString('base64url');
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generatePrivateKeyBundle(options: {
  ownerName: string;
  ownerEmail: string;
  department: DepartmentId;
  positionTitle: string;
}): Promise<ReissuedPrivateKeyRecord> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const digestBuffer = await crypto.subtle.digest('SHA-256', randomBytes);
  const fingerprintSha256 = toHex(digestBuffer);
  const keyId = `craftly_key_${fingerprintSha256.slice(0, 12)}`;

  return {
    version: '1.0',
    keyId,
    fingerprintSha256,
    issuedAt: new Date().toISOString(),
    ownerName: options.ownerName,
    ownerEmail: options.ownerEmail,
    department: options.department,
    positionTitle: options.positionTitle,
    revokesPriorKeys: true,
    secretKeyBase64Url: toBase64Url(randomBytes),
  };
}

function escapePdfString(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

export function buildLegalAgreementPdfBytes(options: {
  fullName: string;
  positionTitle: string;
  departmentLabel: string;
  email: string;
  phone: string;
}): Uint8Array {
  const lines = [
    'People of Craftly - Workspace Legal Agreement Summary',
    `Signatory: ${options.fullName}`,
    `Position: ${options.positionTitle}`,
    `Department: ${options.departmentLabel}`,
    `Workspace Email: ${options.email || 'Registered Account'}`,
    `Registered Phone: ${options.phone || 'On file'}`,
    'Agreement Status: Executed & Active',
    'Scope: Workspace confidentiality, dataset integrity, and role-scoped access.',
  ];

  const textOps = lines
    .map((line, index) => {
      const y = 740 - index * 24;
      const fontSize = index === 0 ? 15 : 11;
      return `BT /F1 ${fontSize} Tf 54 ${y} Td (${escapePdfString(line)}) Tj ET`;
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

export function buildPersonalInvitationLink(origin: string, userId: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '') || 'https://craftly.ai';
  const shortCode = (userId || 'member').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'member';
  return `${cleanOrigin}/?invite=${shortCode}`;
}

export type DepartmentShiftStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export interface DepartmentShiftRequest {
  id: string;
  requester_id: string;
  requester_name: string;
  from_department: DepartmentId;
  to_department: DepartmentId;
  reason: string;
  status: DepartmentShiftStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

const NODE_PREF_KEY = 'craftly_decentralized_node_enabled';
const KEY_META_STORAGE_KEY = 'craftly_active_private_key_meta_v1';
const SHIFT_CACHE_KEY = 'craftly_department_shift_requests_v1';

export function readDecentralizedNodeEnabled(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(NODE_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeDecentralizedNodeEnabled(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(NODE_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore localStorage limits
  }
}

export interface StoredKeyFingerprintMeta {
  keyId: string;
  fingerprintSha256: string;
  issuedAt: string;
}

export function readActivePrivateKeyMeta(): StoredKeyFingerprintMeta | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(KEY_META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredKeyFingerprintMeta) : null;
  } catch {
    return null;
  }
}

export function writeActivePrivateKeyMeta(meta: StoredKeyFingerprintMeta): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(KEY_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore localStorage limits
  }
}

export function readDepartmentShiftCache(): DepartmentShiftRequest[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(SHIFT_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as DepartmentShiftRequest[]) : [];
  } catch {
    return [];
  }
}

export function writeDepartmentShiftCache(items: DepartmentShiftRequest[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SHIFT_CACHE_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore localStorage limits
  }
}
