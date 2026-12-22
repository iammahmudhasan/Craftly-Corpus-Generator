/** What the signed-in member still has to do about the Code of Conduct. */
export interface ConductStatus {
  required: boolean;
  version: number | null;
  title?: string;
  /** Sent when it must be signed, or when asked for. */
  body?: string | null;
  published_at?: string;
  signed_version?: number | null;
  signed_at?: string | null;
  legal_name?: string | null;
}

export interface ConductSubmission {
  userId: string;
  version: number;
  legalName: string;
  signature: Blob;
}

/** A member's signed record, as the CEO sees it. */
export interface MemberSignature {
  legal_name: string;
  signature_path: string;
  version: number;
  signed_at: string;
}
