import { useCallback, useEffect, useState } from 'react';
import { decideMfaGate, describeMfaError, isCompleteTotpCode, normalizeTotpCode } from './mfa.model';
import { loadMfaStatus, startTotpEnrollment, verifyTotpCode } from './mfa.service';
import type { MfaGate, MfaStatus, TotpEnrollment } from './mfa.types';

/**
 * Decides whether the signed-in user must enter a code or set up an
 * authenticator before the workspace opens. Waits for the profile, because
 * only admins are required to set one up.
 */
export function useMfaGate(userId: string | null, isAdmin: boolean, profileReady: boolean) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) {
      setStatus(null);
      return;
    }
    try {
      setError(null);
      setStatus(await loadMfaStatus());
    } catch (err) {
      setError(describeMfaError(err));
    }
  }, [userId]);

  useEffect(() => {
    setStatus(null);
    void refresh();
  }, [refresh]);

  const loading = Boolean(userId) && (!profileReady || (status === null && error === null));
  const gate: MfaGate = !userId || !status ? 'none' : decideMfaGate(status, isAdmin);
  return { gate, loading, error, factorId: status?.factorId ?? null, refresh };
}

function useCodeEntry(onVerified: () => void | Promise<void>) {
  const [code, setCodeRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setCode = (v: string) => setCodeRaw(normalizeTotpCode(v));

  const submit = async (factorId: string | null) => {
    if (!factorId || !isCompleteTotpCode(code) || busy) return;
    setBusy(true);
    setError(null);
    try {
      await verifyTotpCode(factorId, code);
      await onVerified();
    } catch (err) {
      setError(describeMfaError(err));
      setCodeRaw('');
    } finally {
      setBusy(false);
    }
  };
  return { code, setCode, busy, error, setError, submit, ready: isCompleteTotpCode(code) };
}

/** Asks for the current code from the user's authenticator app. */
export function useTotpChallenge(factorId: string | null, onVerified: () => void | Promise<void>) {
  const entry = useCodeEntry(onVerified);
  return { ...entry, submit: () => entry.submit(factorId) };
}

/** Shows a QR code, then confirms the first code from the app. */
export function useTotpSetup(onVerified: () => void | Promise<void>) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [starting, setStarting] = useState(false);
  const entry = useCodeEntry(onVerified);
  const { setError } = entry;

  const start = useCallback(async () => {
    setStarting(true);
    setError(null);
    try {
      setEnrollment(await startTotpEnrollment());
    } catch (err) {
      setError(describeMfaError(err));
    } finally {
      setStarting(false);
    }
  }, [setError]);

  useEffect(() => {
    void start();
  }, [start]);

  return { ...entry, enrollment, starting, restart: start, submit: () => entry.submit(enrollment?.factorId ?? null) };
}
