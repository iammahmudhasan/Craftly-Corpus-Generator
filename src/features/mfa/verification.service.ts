import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { supabase } from '../../lib/supabase';
import { deviceName } from '../../lib/device';
import type { AccountRecovery, MemberPasskey, VerificationMethods } from './mfa.types';

interface SessionTokens { access_token: string; refresh_token: string }

/** Calls the account-verify function; a refusal becomes an Error with its message. */
async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke(`account-verify?action=${action}`, { body });
  if (!error) return data as T;
  const context = (error as { context?: unknown }).context;
  const detail = context instanceof Response ? await context.json().catch(() => null) : null;
  throw new Error(typeof detail?.error === 'string' ? detail.error : 'No connection to the server.');
}

/** The server renews the session when it verifies it; the browser must continue with the new one. */
async function adopt(session: SessionTokens | null): Promise<void> {
  if (!session) return;
  const { error } = await supabase.auth.setSession(session);
  if (error) throw error;
}

/** The browser's own errors are technical; most mean that the member closed the prompt. */
async function prompt<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const { name, code } = (err ?? {}) as { name?: string; code?: string };
    if (name === 'InvalidStateError' || code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') throw new Error('This device already has a passkey for your account.');
    if (name === 'NotAllowedError' || name === 'AbortError') throw new Error('The passkey prompt was closed or timed out. Please try again.');
    throw new Error('This browser could not use a passkey. Try another method.');
  }
}

export async function signInWithPasskey(): Promise<void> {
  const { options } = await call<{ options: PublicKeyCredentialRequestOptionsJSON }>('passkey_login_options');
  const response = await prompt(() => startAuthentication({ optionsJSON: options }));
  await adopt((await call<{ session: SessionTokens }>('passkey_login', { response })).session);
}

export async function signInWithRecoveryCode(code: string): Promise<number> {
  const out = await call<{ session: SessionTokens; codes_left: number }>('recovery_login', { code });
  await adopt(out.session);
  return out.codes_left;
}

export async function addPasskey(): Promise<MemberPasskey[]> {
  const { options, session } = await call<{ options: PublicKeyCredentialCreationOptionsJSON; session: SessionTokens | null }>('passkey_add_options');
  await adopt(session);
  const response = await prompt(() => startRegistration({ optionsJSON: options }));
  return (await call<{ passkeys: MemberPasskey[] }>('passkey_add', { response, name: deviceName(navigator.userAgent) })).passkeys;
}

export async function removePasskey(id: string): Promise<MemberPasskey[]> {
  return (await call<{ passkeys: MemberPasskey[] }>('passkey_remove', { id })).passkeys;
}

/** Replaces every earlier code. The new ones can be read only now. */
export async function createRecoveryCodes(): Promise<string[]> {
  const out = await call<{ codes: string[]; session: SessionTokens | null }>('recovery_create');
  await adopt(out.session);
  return out.codes;
}

export async function loadVerificationMethods(): Promise<VerificationMethods> {
  const out = await call<{ passkeys: MemberPasskey[]; codes_left: number; email_verified: boolean }>('status');
  return { passkeys: out.passkeys, codesLeft: out.codes_left, emailVerified: out.email_verified };
}

export const loadAccountRecovery = () => call<AccountRecovery>('account_recovery');
export const stopAccountRecovery = () => call<AccountRecovery>('account_recovery_stop');
export const startAccountRecovery = (code: string) => call<AccountRecovery>('account_recovery_start', { code });

export async function sendRecoveryMail(): Promise<void> {
  await call('account_recovery_mail');
}

/** Every second step is gone afterwards; the refreshed session leads to the setup screen. */
export async function finishAccountRecovery(code: string): Promise<void> {
  await call('account_recovery_finish', { code });
  const { error } = await supabase.auth.refreshSession();
  if (error) throw error;
}

/** For the warning inside the workspace: is a recovery of my account under way? */
export async function hasWaitingRecovery(): Promise<boolean> {
  const { data, error } = await supabase
    .from('member_account_recoveries')
    .select('id')
    .eq('status', 'waiting')
    .gt('expires_at', new Date().toISOString())
    .limit(1);
  return !error && Boolean(data?.length);
}

export async function sendEmailCode(): Promise<void> {
  await call('email_mail');
}

export async function verifyEmailCode(code: string): Promise<void> {
  await call('email_verify', { code });
}
