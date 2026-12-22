import { useCallback, useEffect, useRef, useState } from 'react';
import { decideMfaGate, describeMfaError, isCompleteTotpCode, normalizeTotpCode } from './mfa.model';
import { loadMfaStatus, startTotpEnrollment, verifyTotpCode } from './mfa.service';
import type { MfaGate, MfaStatus, TotpEnrollment } from './mfa.types';

/**
 * Decides whether the signed-in user must enter a code or set up an
 * authenticator before the workspace opens. If the state cannot be read, `failed`
 * keeps the workspace closed and offers a retry.
 */
export function useMfaGate(userId: string | null, isPasswordRecovery: boolean, profileReady: boolean) {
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
  const gate: MfaGate = !userId || !status ? 'none' : decideMfaGate(status, isPasswordRecovery);
  const failed = userId && !status ? error : null;
  return { gate, loading, failed, factorId: status?.factorId ?? null, refresh };
}

/** The code field. The sixth digit sends the code at once, typed, pasted or filled in by the phone. */
function useCodeEntry(factorId: string | null, onVerified: () => void | Promise<void>) {
  const [code, setCodeRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const send = async (value: string) => {
    if (!factorId || !isCompleteTotpCode(value) || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await verifyTotpCode(factorId, value);
      await onVerified();
    } catch (err) {
      setError(describeMfaError(err));
      setCodeRaw('');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const setCode = (input: string) => {
    if (inFlight.current) return;
    const next = normalizeTotpCode(input);
    setCodeRaw(next);
    if (next !== code) void send(next);
  };
  return { code, setCode, busy, error, setError, submit: () => void send(code), ready: isCompleteTotpCode(code) };
}

/** Asks for the current code from the user's authenticator app. */
export function useTotpChallenge(factorId: string | null, onVerified: () => void | Promise<void>) {
  return useCodeEntry(factorId, onVerified);
}

/** Shows a QR code, then confirms the first code from the app. */
export function useTotpSetup(onVerified: () => void | Promise<void>) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [starting, setStarting] = useState(true);
  const entry = useCodeEntry(enrollment?.factorId ?? null, onVerified);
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

  return { ...entry, enrollment, starting, restart: start };
}
