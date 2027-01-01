import { decodeJwtPayload } from './sessionClock';

/** How public.check_session refuses a session that is gone (second_step_everywhere migration). */
const ENDED = 'PT401';

const sessionOf = (token: string | null | undefined): unknown => decodeJwtPayload(token)?.session_id ?? null;

/**
 * The server can end the session of this device while the page is open: "Sign out everywhere" on another
 * device, or the week of an admin. Then every table refuses; the page must not stay there with errors on it.
 * `onEnd` gets the session that ended: a late answer to an earlier one must not end a new sign-in.
 */
export function watchSessionEnd(run: typeof fetch, onEnd: (sessionId: unknown) => void): typeof fetch {
  return async (input, init) => {
    const res = await run(input, init);
    if (res.status === 401) {
      const body = (await res.clone().json().catch(() => null)) as { code?: unknown } | null;
      if (body?.code === ENDED) onEnd(sessionOf(new Headers(init?.headers).get('authorization')?.replace(/^Bearer\s+/i, '')));
    }
    return res;
  };
}

export const isSession = (accessToken: string | undefined, sessionId: unknown): boolean => sessionId !== null && sessionOf(accessToken) === sessionId;
