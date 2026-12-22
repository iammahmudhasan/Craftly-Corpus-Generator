import { useCallback, useEffect, useState } from 'react';
import { MAX_IDENTITY_FILES } from './conduct.constants';
import { identityFileProblem, missingForSignature } from './conduct.model';
import { fetchMyConduct, signConduct } from './conduct.service';
import type { ConductStatus, IdentityKind } from './conduct.types';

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

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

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

/** The signing form: agreement, legal name, document and drawn signature. */
export function useConductForm(userId: string, status: ConductStatus, onSigned: () => void | Promise<void>) {
  const [agreed, setAgreed] = useState(false);
  const [knowsConsequence, setKnowsConsequence] = useState(false);
  const [legalName, setLegalName] = useState(status.legal_name ?? '');
  const [idKind, setIdKind] = useState<IdentityKind | null>(null);
  const [idFiles, setIdFiles] = useState<File[]>([]);
  const [signature, setSignature] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsIdentity = status.needs_identity !== false;

  const addFiles = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    const problem = files.map(identityFileProblem).find(Boolean) ?? null;
    setError(problem);
    if (!problem) setIdFiles((prev) => [...prev, ...files].slice(0, MAX_IDENTITY_FILES));
  };
  const removeFile = (index: number) => setIdFiles((prev) => prev.filter((_, i) => i !== index));

  const missing = missingForSignature({ agreed, knowsConsequence, legalName, needsIdentity, idKind, idFileCount: idFiles.length, hasSignature: Boolean(signature) });

  const submit = async () => {
    if (busy) return;
    if (missing || !signature || !status.version) {
      setError(missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signConduct({
        userId,
        version: status.version,
        legalName,
        signature,
        idKind: needsIdentity ? idKind : null,
        idFiles: needsIdentity ? idFiles : [],
      });
      await onSigned();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return { agreed, setAgreed, knowsConsequence, setKnowsConsequence, legalName, setLegalName, idKind, setIdKind, idFiles, addFiles, removeFile, setSignature, needsIdentity, busy, error, submit };
}
