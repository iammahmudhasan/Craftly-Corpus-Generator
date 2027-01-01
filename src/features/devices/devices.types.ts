/** One place where the account is signed in. */
export interface SignedInDevice {
  id: string;
  name: string;
  phone: boolean;
  signedInAt: string;
  lastSeenAt: string;
  thisOne: boolean;
  /** False: somebody entered the password there, but not the code. Nothing can be read with it. */
  codeEntered: boolean;
}
