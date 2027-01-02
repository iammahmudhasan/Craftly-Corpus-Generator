import { useCallback, useEffect, useRef, useState } from 'react';
import { answerAddress, firstChoice, readQuery } from './connect.model';
import { connectApp, disconnectApp, fetchConnectedApps, fetchOffer } from './connect.service';
import type { AppScope, ConnectedApp, ConnectOffer } from './connect.types';

const words = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Please try again.');

/** The page an app sends a member to. */
export function useConnectPage(search: string) {
  const [query] = useState(() => readQuery(search));
  const [offer, setOffer] = useState<ConnectOffer | null>(null);
  const [chosen, setChosen] = useState<AppScope[]>([]);
  /** For a website we do not know: the member says that they came from there. */
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(query ? null : 'This page is opened by an app that wants to be connected. Start there.');
  const [busy, setBusy] = useState(false);
  /** Set once the answer is on its way: the address, for a browser that stays here. */
  const [goingTo, setGoingTo] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!query) return;
    setError(null);
    try {
      const next = await fetchOffer(query);
      setOffer(next);
      setChosen(firstChoice(next));
    } catch (err) {
      setError(words(err));
    }
  }, [query]);
  useEffect(() => void load(), [load]);

  const leaveWith = (answer: { code: string } | { error: string }) => {
    if (!query) return;
    const address = answerAddress(query, answer, window.location.origin);
    setGoingTo(address);
    window.location.assign(address);
  };
  const mayAllow = offer !== null && (offer.place !== 'website' || sure);
  const allow = async () => {
    if (!query || busy || !mayAllow) return;
    setBusy(true);
    setError(null);
    try {
      leaveWith({ code: await connectApp(query, chosen) });
    } catch (err) {
      setError(words(err));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (scope: AppScope) => setChosen((now) => (now.includes(scope) ? now.filter((s) => s !== scope) : [...now, scope]));
  return { query, offer, chosen, toggle, sure, setSure, mayAllow, error, busy, goingTo, load, allow, refuse: () => leaveWith({ error: 'access_denied' }) };
}

/** The apps on the account page. */
export function useConnectedApps() {
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const run = useCallback(async (name: string, work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(name);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(words(err));
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, []);
  const load = useCallback(() => run('load', async () => setApps(await fetchConnectedApps())), [run]);
  useEffect(() => void load(), [load]);

  const disconnect = (id: string) =>
    run(id, async () => {
      await disconnectApp(id);
      setApps((now) => now && now.filter((a) => a.id !== id));
    });
  return { apps, busy, error, load, disconnect };
}
