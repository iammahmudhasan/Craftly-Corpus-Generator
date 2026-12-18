export type AssuranceLevel = 'aal1' | 'aal2';

/** What the signed-in user must do before the workspace opens. */
export type MfaGate = 'none' | 'challenge' | 'setup';

export interface MfaStatus {
  currentLevel: AssuranceLevel | null;
  nextLevel: AssuranceLevel | null;
  /** Id of the verified authenticator-app factor, if the user has one. */
  factorId: string | null;
}

export interface TotpEnrollment {
  factorId: string;
  /** SVG QR code as a data URL, ready for an <img>. */
  qrCode: string;
  /** The same secret as text, for typing into an app by hand. */
  secret: string;
}
