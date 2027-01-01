import { useEffect } from 'react';
import { startPoll } from '../../lib/poll';
import { AWAY_MS, ENTRY_MS, IDLE_MS, LOOK_MS, TRY_MS } from './appUpdate.constants';
import { currentBuildId, isAppReloadHeld, isStaleBuild } from './appUpdate.model';
import { fetchLiveBuildId, loadVersion } from './appUpdate.service';
import { hasUnsavedWork, watchUnsaved } from './unsaved.service';

/**
 * Loads a new version of the workspace by itself (docs/decisions/0066), behind the loading screen: when the
 * page is opened or come back to, while it is out of sight, or after some minutes without a touch. Never
 * while an upload, a call, a typed text or an open dialog would be lost; then at the next of these moments.
 */
export function useAppUpdate(enabled: boolean): void {
  useEffect(() => {
    const current = currentBuildId();
    if (!enabled || !current) return;
    let over = false;
    let waiting: string | null = null;
    let entered = Date.now();
    let touched = Date.now();
    let left = Infinity;
    const load = () => {
      if (waiting && !isAppReloadHeld() && !hasUnsavedWork()) loadVersion(waiting);
    };
    const poll = startPoll(
      async () => {
        if (!waiting) {
          const live = await fetchLiveBuildId();
          if (over || !isStaleBuild(current, live)) return live !== null;
          waiting = live;
        }
        const now = Date.now();
        if (document.visibilityState === 'hidden' || now - entered < ENTRY_MS || now - touched > IDLE_MS) load();
        return true;
      },
      { every: () => (waiting ? TRY_MS : LOOK_MS) }
    );
    const onEntry = () => {
      entered = Date.now();
      load();
      poll.soon();
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? onEntry() : load());
    const onBlur = () => (left = Date.now());
    const onFocus = () => {
      if (Date.now() - left > AWAY_MS) onEntry();
      left = Infinity;
    };
    const onTouch = () => (touched = Date.now());
    const stopUnsaved = watchUnsaved();
    const touches = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    for (const type of touches) window.addEventListener(type, onTouch, { passive: true, capture: true });
    return () => {
      over = true;
      poll.stop();
      stopUnsaved();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      for (const type of touches) window.removeEventListener(type, onTouch, { capture: true });
    };
  }, [enabled]);
}
