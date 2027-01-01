import { useEffect } from 'react';
import { forgetPerson } from './leftovers';
import { forgetShared, stayShared } from './sharedComputer';

/** Takes away what somebody left on a shared computer: when they sign out, or the next time the workspace opens there. */
export function useSharedComputer(userId: string | null, loading: boolean): void {
  useEffect(() => {
    if (loading) return;
    const clean = () => forgetShared(forgetPerson).catch((err: unknown) => console.warn('What was left on this computer could not be removed:', err));
    void clean();
    if (!userId) return;
    const leave = stayShared(userId);
    return () => void leave().then(clean);
  }, [userId, loading]);
}
