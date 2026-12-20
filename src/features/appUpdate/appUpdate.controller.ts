import { useCallback, useEffect, useState } from 'react';
import { APP_VERSION_POLL_MS } from './appUpdate.constants';
import { currentBuildId, isAppReloadHeld, isStaleBuild } from './appUpdate.model';
import { fetchLiveBuildId } from './appUpdate.service';

/**
 * Notices a new deploy in a tab that stays open for hours. Checks every few minutes and when
 * the tab comes back; once stale, reloads by itself as soon as the tab is hidden and no upload
 * queue is on screen, so the next visit runs the new rules and screens.
 */
export function useAppUpdate(): { stale: boolean; reload: () => void } {
  const [stale, setStale] = useState(false);
  const reload = useCallback(() => window.location.reload(), []);

  useEffect(() => {
    const current = currentBuildId();
    if (!current) return;
    let cancelled = false;
    let known = false;
    const check = async () => {
      if (known) return;
      const live = await fetchLiveBuildId();
      if (!cancelled && isStaleBuild(current, live)) {
        known = true;
        setStale(true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void check();
      else if (known && !isAppReloadHeld()) window.location.reload();
    };
    void check();
    const timer = window.setInterval(() => void check(), APP_VERSION_POLL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
    };
  }, []);

  return { stale, reload };
}
