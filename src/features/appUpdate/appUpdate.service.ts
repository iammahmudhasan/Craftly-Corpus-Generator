import { APP_VERSION_URL } from './appUpdate.constants';

/** The build id the live site serves now, or null when it can't be read (offline, dev). */
export async function fetchLiveBuildId(): Promise<string | null> {
  try {
    const res = await fetch(`${APP_VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { build?: unknown };
    return typeof body.build === 'string' && body.build.trim() ? body.build.trim() : null;
  } catch {
    return null;
  }
}
