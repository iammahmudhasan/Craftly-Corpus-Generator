import { useCallback, useEffect, useRef, useState } from 'react';
import { decideMfaGate, describeMfaError, isCompleteTotpCode, isGateLoading, isSetupGone, normalizeTotpCode, SETUP_GONE } from './mfa.model';
import { askBeforeNewAuthenticator, keptMfaStatus, loadMfaStatus, removeOtherAuthenticators, startTotpEnrollment, verifyTotpCode } from './mfa.service';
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
    let on = true;
    // Opens at once for somebody whose session already passed; the server's answer comes after and may still close it.
    if (userId)
      void keptMfaStatus()
        .catch(() => null)
        .then((kept) => on && kept && decideMfaGate(kept) === 'none' && setStatus((now) => now ?? kept));
    void refresh();
    return () => {
      on = false;
    };
  }, [refresh, userId]);

  const gate: MfaGate = !userId || !status ? 'none' : decideMfaGate(status, isPasswordRecovery);
  const loading = Boolean(userId) && isGateLoading({ answered: status !== null || error !== null, gate, profileReady });
  const failed = userId && !status ? error : null;
  return { gate, loading, failed, factorId: status?.factorId ?? null, refresh };
}

/** The code field. The sixth digit sends the code at once, typed, pasted or filled in by the phone. */
function useCodeEntry(factorId: string | null, onVerified: () => void | Promise<void>, setup?: { before: () => Promise<void>; renew: () => Promise<void> }) {
  const [code, setCodeRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const send = async (value: string) => {
    if (!isCompleteTotpCode(value) || inFlight.current) return;
    if (!factorId) {
      setError('Your account has no authenticator app. Use another method.');
      setCodeRaw('');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await setup?.before();
      await verifyTotpCode(factorId, value);
      await onVerified();
    } catch (err) {
      if (setup && isSetupGone(err)) {
        await setup.renew();
        setError((now) => now ?? SETUP_GONE);
      } else setError(describeMfaError(err));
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

/** Shows a QR code, then confirms the first code from the app; an earlier app is then removed. */
export function useTotpSetup(onVerified: () => void | Promise<void>) {
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [starting, setStarting] = useState(true);
  const factorId = enrollment?.factorId ?? null;
  // It asks again at the end, because the QR code may have been open for an hour. Any code entered meanwhile ends this set-up.
  const entry = useCodeEntry(factorId, async () => {
    if (factorId) await removeOtherAuthenticators(factorId);
    await onVerified();
  }, { before: askBeforeNewAuthenticator, renew: () => start() });
  const { setError } = entry;

  const startInFlight = useRef(false);
  const start = useCallback(async () => {
    // Two starts at once would swap the QR code after it was scanned.
    if (startInFlight.current) return;
    startInFlight.current = true;
    setStarting(true);
    setError(null);
    try {
      await askBeforeNewAuthenticator();
      setEnrollment(await startTotpEnrollment());
    } catch (err) {
      setError(describeMfaError(err));
    } finally {
      startInFlight.current = false;
      setStarting(false);
    }
  }, [setError]);

  useEffect(() => {
    void start();
  }, [start]);

  return { ...entry, enrollment, starting, restart: start };
}
