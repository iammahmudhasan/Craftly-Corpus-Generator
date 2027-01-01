import { isShared } from './sharedComputer';

/** The passkey last used on this device, for "Welcome back" on the sign-in page (docs/decisions/0076). It opens nothing by itself. */
const KEY = 'craftly.passkey';

export interface KeptPasskey {
  id: string;
  name: string;
}

export function keptPasskey(): KeptPasskey | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<KeptPasskey> | null;
    return typeof kept?.id === 'string' && typeof kept.name === 'string' ? { id: kept.id, name: kept.name } : null;
  } catch {
    return null;
  }
}

/** Never on a shared computer: the next person would read the name. */
export function keepPasskey(passkey: KeptPasskey): void {
  if (isShared()) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(passkey));
  } catch {
    // Without storage the sign-in page starts with the password.
  }
}

export function forgetPasskey(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}
