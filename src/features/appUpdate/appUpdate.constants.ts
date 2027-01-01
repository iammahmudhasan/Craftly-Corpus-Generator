/** Written next to index.html by the build; the tab compares its own id with this one. */
export const APP_VERSION_URL = '/app-version.json';
/** How often an open page looks for a new version. */
export const LOOK_MS = [5 * 60_000, 6 * 60_000] as const;
/** How often a page that knows of one looks whether it may load it. */
export const TRY_MS = [20_000, 30_000] as const;
/** Just opened or come back to: nothing has been started yet, so the new version loads at once. */
export const ENTRY_MS = 10_000;
/** Another window was in front for this long; a passkey or file question is shorter. */
export const AWAY_MS = 2 * 60_000;
/** Nobody has touched the open page for this long. */
export const IDLE_MS = 5 * 60_000;
/** The same version is not loaded twice within this time, should the server still hand out the old page. */
export const SAME_VERSION_MS = 10 * 60_000;
/** Chosen files wait in the page for a while before they are sent. */
export const FILES_MS = 10 * 60_000;
