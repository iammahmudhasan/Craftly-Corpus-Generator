import { showBoot } from '../boot';
import { APP_VERSION_URL } from './appUpdate.constants';
import { mayLoadVersion } from './appUpdate.model';
import { askServer } from '../../lib/askServer';

const LOADED_KEY = 'craftly_version_loaded';

/** The build id the live site serves now, or null when it can't be read (offline, dev). */
export async function fetchLiveBuildId(): Promise<string | null> {
  try {
    const res = await askServer(`${APP_VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { build?: unknown };
    return typeof body.build === 'string' && body.build.trim() ? body.build.trim() : null;
  } catch {
    return null;
  }
}

/** Covers the page with the loading screen and loads the new version. Not again and again when the old page keeps coming. */
export function loadVersion(build: string): void {
  try {
    if (!mayLoadVersion(build, sessionStorage.getItem(LOADED_KEY), Date.now())) return;
    sessionStorage.setItem(LOADED_KEY, `${build} ${Date.now()}`);
  } catch {
    return;
  }
  showBoot(true);
  // A moment for the browser to paint the screen; it stays until the new page paints the same one.
  setTimeout(() => window.location.reload(), 60);
}
