/** The build this tab is running, baked in at build time (vite.config.ts). Empty in dev. */
export function currentBuildId(): string {
  return typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__.trim() : '';
}

/** A tab is stale once the live site serves a different build than the one it loaded. */
export function isStaleBuild(current: string, live: string | null): boolean {
  return Boolean(current && live && current !== live);
}

// Work that a reload would lose (an upload queue on screen). Counted, so several parts can hold it.
let busyHolds = 0;
export function holdAppReload(hold: boolean): void {
  busyHolds = Math.max(0, busyHolds + (hold ? 1 : -1));
}
export function isAppReloadHeld(): boolean {
  return busyHolds > 0;
}
