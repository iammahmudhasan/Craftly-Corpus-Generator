import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMyDevices, sayDevice, signOutDevices } from './devices.service';
import type { SignedInDevice } from './devices.types';

/** With the id of the member once the second step is done. */
export function useDeviceSeen(userId: string | null): void {
  useEffect(() => {
    // Without an answer the server tells the member of a sign-in it knows nothing about, which is the safe side.
    if (userId) void sayDevice().catch(() => undefined);
  }, [userId]);
}

export function useMyDevices() {
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const run = useCallback(async (name: string, work: () => Promise<void>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(name);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      return false;
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, []);

  const load = useCallback(() => run('load', async () => setDevices(await fetchMyDevices())), [run]);
  useEffect(() => void load(), [load]);

  /** null: every other device. */
  const signOut = (id: string | null) =>
    run(id ?? 'all', async () => {
      await signOutDevices(id);
      setDevices((now) => now && now.filter((d) => d.thisOne || (id !== null && d.id !== id)));
    });
  return { devices, busy, error, load, signOut };
}
