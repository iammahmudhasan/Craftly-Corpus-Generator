import { useCallback, useEffect, useRef, useState } from 'react';
import { missingForSignature } from './conduct.model';
import { fetchMyConduct, signConduct } from './conduct.service';
import type { ConductStatus } from './conduct.types';

/** Decides whether the member must sign before the workspace opens. If that cannot be read, it stays closed. */
export function useConductGate(userId: string | null, enabled: boolean) {
  const [loaded, setLoaded] = useState<{ userId: string; status: ConductStatus } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      setFailed(null);
      setLoaded({ userId, status: await fetchMyConduct() });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err));
    }
  }, [userId]);

  // Asked together with the second step, not after it: one answer less to wait for. It opens nothing by itself.
  const early = useRef<Promise<ConductStatus | null> | null>(null);
  useEffect(() => {
    early.current = userId ? fetchMyConduct().catch(() => null) : null;
  }, [userId]);
  useEffect(() => {
    if (!enabled || !userId) return;
    let on = true;
    void Promise.resolve(early.current).then((found) => {
      early.current = null;
      if (!on) return;
      if (found) setLoaded({ userId, status: found });
      else void refresh();
    });
    return () => {
      on = false;
    };
  }, [enabled, userId, refresh]);

  const status = loaded && loaded.userId === userId ? loaded.status : null;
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
