import type { IdentityKind } from './conduct.types';

export const IDENTITY_KINDS: readonly { id: IdentityKind; label: string }[] = [
  { id: 'national_id', label: 'National ID (NID)' },
  { id: 'passport', label: 'Passport' },
  { id: 'birth_certificate', label: 'Birth certificate' },
  { id: 'student_id', label: 'Student ID or certificate' },
  { id: 'other', label: 'Other document with your name' },
];

export const MAX_IDENTITY_FILES = 3;
export const MAX_IDENTITY_FILE_BYTES = 10 * 1024 * 1024;

export const CONDUCT_TITLE = 'Craftly Terms and Code of Conduct';
