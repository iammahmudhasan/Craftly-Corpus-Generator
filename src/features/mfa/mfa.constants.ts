/** The authenticator the server holds for passkeys and recovery codes (account-verify/server_factor.ts); never shown. */
export const SERVER_FACTOR_NAME = 'Craftly server';

export const RECOVERY_CODES_FILE = 'craftly-recovery-codes';

/** Name to type when an authenticator app asks for the account name. */
export const MFA_ACCOUNT_NAME = 'Craftly';

/** Steps for adding the key by hand, worded after Google Authenticator's own screens. */
export const MANUAL_SETUP_STEPS: { title: string; detail: string }[] = [
  {
    title: 'Open the add screen',
    detail: 'Google Authenticator: tap +, then "Enter a setup key". Microsoft Authenticator: tap +, "Other account", then "Enter code manually".',
  },
  { title: `Account name: ${MFA_ACCOUNT_NAME}`, detail: 'Any name works. It only helps you find this code in the app.' },
  { title: 'Your key: paste the key above', detail: 'Tap Copy, then paste. Spaces do not matter.' },
  { title: 'Type of key: Time based', detail: 'Not "Counter based". Then tap Add.' },
];

export const MANUAL_KEY_NOTE =
  'The key has only the letters A–Z and the digits 2–7. A round O is always the letter O, never zero, so copy it rather than type it.';
