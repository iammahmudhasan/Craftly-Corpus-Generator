import { useCallback, useEffect, useRef, useState } from 'react';
import { missingForSignature } from './conduct.model';
import { fetchMyConduct, signConduct } from './conduct.service';
import type { ConductStatus } from './conduct.types';

/** Whose signature the server has confirmed on this device. Signing once is enough, so the next start need not wait for the answer. */
const SIGNED_KEY = 'craftly_conduct_signed';
const SIGNED: ConductStatus = { required: false, version: null };
function signedBefore(userId: string | null): boolean {
  try {
    return userId !== null && window.localStorage.getItem(SIGNED_KEY) === userId;
  } catch {
    return false;
  }
}
function remember(userId: string, status: ConductStatus): void {
  try {
    if (!status.required && status.signed_version) window.localStorage.setItem(SIGNED_KEY, userId);
    else window.localStorage.removeItem(SIGNED_KEY);
  } catch {
    // Not kept: the next start asks first.
  }
}

/** Decides whether the member must sign before the workspace opens. If that cannot be read, it stays closed. */
export function useConductGate(userId: string | null, verified: boolean, enabled: boolean) {
  const [loaded, setLoaded] = useState<{ userId: string; status: ConductStatus } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      setFailed(null);
      const status = await fetchMyConduct();
      remember(userId, status);
      setLoaded({ userId, status });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err));
    }
  }, [userId]);

  // Asked as soon as the server answers this session, not when the page is ready for it: one answer less to wait for. It opens nothing by itself.
  const early = useRef<Promise<ConductStatus | null> | null>(null);
  useEffect(() => {
    early.current = userId && verified ? fetchMyConduct().catch(() => null) : null;
  }, [userId, verified]);
  useEffect(() => {
    if (!enabled || !userId) return;
    let on = true;
    void Promise.resolve(early.current).then((found) => {
      early.current = null;
      if (!on) return;
      if (found) {
        remember(userId, found);
        setLoaded({ userId, status: found });
      } else if (!signedBefore(userId)) void refresh();
    });
    return () => {
      on = false;
    };
  }, [enabled, userId, refresh]);

  const status = loaded && loaded.userId === userId ? loaded.status : signedBefore(userId) ? SIGNED : null;
  const active = Boolean(userId) && enabled;
  return {
    status,
    loading: active && !status && !failed,
    failed: active && !status ? failed : null,
    mustSign: active && Boolean(status?.required),
    refresh,
  };
}

/** The signing form: legal name, drawn signature and agreement. */
export function useConductForm(userId: string, status: ConductStatus, onSigned: () => void | Promise<void>) {
  const [agreed, setAgreed] = useState(false);
  const [knowsConsequence, setKnowsConsequence] = useState(false);
  const [legalName, setLegalName] = useState(status.legal_name ?? '');
  const [signature, setSignature] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const missing = missingForSignature({ agreed, knowsConsequence, legalName, hasSignature: Boolean(signature) });

  const submit = async () => {
    if (busy) return;
    if (missing || !signature || !status.version) {
      setError(missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signConduct({ userId, version: status.version, legalName, signature });
      await onSigned();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return { agreed, setAgreed, knowsConsequence, setKnowsConsequence, legalName, setLegalName, setSignature, busy, error, submit };
}
