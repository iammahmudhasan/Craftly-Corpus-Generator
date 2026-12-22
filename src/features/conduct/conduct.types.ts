export type IdentityKind = 'national_id' | 'passport' | 'birth_certificate' | 'student_id' | 'other';

/** What the signed-in member still has to do about the Code of Conduct. */
export interface ConductStatus {
  required: boolean;
  version: number | null;
  title?: string;
  /** Sent when it must be signed, or when asked for. */
  body?: string | null;
  published_at?: string;
  /** False once an identity document was given with an earlier version. */
  needs_identity?: boolean;
  signed_version?: number | null;
  signed_at?: string | null;
  legal_name?: string | null;
}

export interface ConductSubmission {
  userId: string;
  version: number;
  legalName: string;
  signature: Blob;
  idKind: IdentityKind | null;
  idFiles: File[];
}

/** A member's signed record, as the CEO sees it. */
export interface MemberIdentity {
  legal_name: string;
  id_kind: IdentityKind;
  id_paths: string[];
  signature_path: string;
  version: number;
  signed_at: string;
}
