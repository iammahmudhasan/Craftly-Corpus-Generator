import { useEffect } from 'react';
import { holdAppReload } from './appUpdate.model';

/** While `active`, a new version waits: for what the page shows once (a key, recovery codes) or is just doing. */
export function useHoldReload(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    holdAppReload(true);
    return () => holdAppReload(false);
  }, [active]);
}
