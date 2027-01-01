import { useCallback, useEffect, useRef, useState } from 'react';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { forgetPasskey, keptPasskey } from '../../lib/keptPasskey';
import { setShared } from '../../lib/sharedComputer';
import { useHoldReload } from '../appUpdate';
import type { VerificationMethods } from './mfa.types';
import { addPasskey, createRecoveryCodes, loadVerificationMethods, removePasskey, sendEmailCode, signInWithPasskeyOnly, verifyEmailCode } from './verification.service';

/** Runs one action at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const run = useCallback(async (name: string, work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(name);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }, []);
  return { busy, error, setError, run };
}

/** Account Profile: the member's passkeys and recovery codes. */
export function useVerificationMethods() {
  const [methods, setMethods] = useState<VerificationMethods | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [emailSent, setEmailSent] = useState(false);
  const { busy, error, run } = useAction();
  // The codes are shown once, and a code from the mail is typed in here.
  useHoldReload(codes !== null || emailSent || busy !== null);

  const load = useCallback(() => run('load', async () => setMethods(await loadVerificationMethods())), [run]);
  useEffect(() => {
    void load();
  }, [load]);

  const setPasskeys = (passkeys: VerificationMethods['passkeys']) => setMethods((m) => (m ? { ...m, passkeys } : m));
  return {
    methods,
    codes,
    busy,
    error,
    load,
    closeCodes: () => setCodes(null),
    addPasskey: () => run('passkey', async () => setPasskeys(await addPasskey())),
    removePasskey: (id: string) => run(id, async () => setPasskeys(await removePasskey(id))),
    emailSent,
    sendEmailCode: () =>
      run('email', async () => {
        await sendEmailCode();
        setEmailSent(true);
      }),
    verifyEmailCode: (code: string) =>
      run('email', async () => {
        await verifyEmailCode(code);
        setEmailSent(false);
        setMethods((m) => (m ? { ...m, emailVerified: true } : m));
      }),
    createCodes: () =>
      run('codes', async () => {
        const next = await createRecoveryCodes();
        setCodes(next);
        setMethods((m) => (m ? { ...m, codesLeft: next.length } : m));
      }),
  };
}

/** The sign-in page: a passkey instead of the password and the code. */
export function usePasskeySignIn() {
  const [kept, setKept] = useState(keptPasskey);
  const { busy, error, setError, run } = useAction();
  return {
    possible: browserSupportsWebAuthn(),
    busy: busy !== null,
    error,
    clear: () => setError(null),
    /** Who used a passkey on this device last, for "Welcome back". */
    kept,
    forget: () => {
      forgetPasskey();
      setKept(null);
      setError(null);
    },
    signInAsKept: () =>
      void run('passkey', () => {
        // A device that keeps a name is somebody's own.
        setShared(false);
        return signInWithPasskeyOnly(kept);
      }),
    /** The browser offers every passkey it has for Craftly. */
    signIn: (shared: boolean) =>
      void run('passkey', () => {
        setShared(shared);
        return signInWithPasskeyOnly(null);
      }),
  };
}
