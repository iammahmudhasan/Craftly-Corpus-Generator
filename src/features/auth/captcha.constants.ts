/**
 * Cloudflare Turnstile site key (public by design; the secret lives only in the
 * Supabase auth settings). VITE_TURNSTILE_SITE_KEY overrides it, e.g. for a
 * test key on another host.
 */
export const TURNSTILE_SITE_KEY: string =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || '0x4AAAAAAG1pNbu6br5HwqYn';

export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const CAPTCHA_REQUIRED_MESSAGE = 'The security check is not finished. Complete it above the button, then try again.';
