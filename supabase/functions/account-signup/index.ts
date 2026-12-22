import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { withEdgeErrorLog } from '../_shared/edge_errors.ts';
import { readSignup } from './validate.ts';

/**
 * account-signup: creates an account without sending an email (docs/decisions/0022). Supabase's own
 * sign-up fails when its confirmation email cannot be sent. The account is held by the
 * on_auth_user_hold_signup trigger until an admin approves it.
 *   POST { email, password, full_name, captcha_token }
 */
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Stops a flood that gets past the captcha; far above any real launch. */
const MAX_PER_HOUR = 1000;

/** Said only after the captcha, so addresses cannot be tested in bulk. */
const REFUSED: Record<string, { code: string; error: string }> = {
  used: { code: 'already_used', error: 'This email already has an account or a request that is waiting. Sign in with the password you chose. If you have just applied, wait for approval first.' },
  closed: { code: 'closed', error: 'This email cannot be used to join Craftly. If you think this is a mistake, talk to the person who invited you.' },
};

/** Creating a user with the service role skips Supabase's captcha check, so it is done here. */
async function captchaPassed(token: unknown): Promise<boolean> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  if (!secret) throw new Error('TURNSTILE_SECRET_KEY is not set');
  if (typeof token !== 'string' || !token || token.length > 4096) return false;
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: token }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`captcha check ${res.status}`);
  const out = await res.json();
  // A wrong key is our mistake, not the visitor's: report it instead of refusing everyone quietly.
  if ((out?.['error-codes'] ?? []).some((c: string) => c.endsWith('-input-secret'))) throw new Error('TURNSTILE_SECRET_KEY is wrong');
  return out?.success === true;
}

Deno.serve(withEdgeErrorLog('account-signup', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const body = await req.json().catch(() => null);
    const input = readSignup(body);
    if (typeof input === 'string') return json({ code: 'invalid', error: input }, 400);
    if (!(await captchaPassed(body.captcha_token))) return json({ code: 'captcha', error: 'The security check did not pass. Please try again.' }, 400);

    const admin = createClient<any>(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const recent = await admin.from('signup_requests').select('user_id', { count: 'exact', head: true })
      .gt('requested_at', new Date(Date.now() - 3_600_000).toISOString());
    if (recent.error) throw new Error(recent.error.message);
    if ((recent.count ?? 0) >= MAX_PER_HOUR) return json({ code: 'busy', error: 'Too many sign-ups right now. Please try again in an hour.' }, 429);

    /** Also frees the address of a removed member who may apply again (docs/decisions/0033). */
    const refusal = async () => {
      const { data, error } = await admin.rpc('claim_signup_email', { p_email: input.email });
      if (error) throw new Error(error.message);
      return data === 'free' ? null : REFUSED[data === 'closed' ? 'closed' : 'used'];
    };
    const refused = await refusal();
    if (refused) return json(refused, 409);

    const { error } = await admin.auth.admin.createUser({
      email: input.email, password: input.password, email_confirm: false, user_metadata: { full_name: input.fullName },
    });
    if (error) {
      // Two requests at the same moment: the database refused the second.
      const late = await refusal();
      if (late) return json(late, 409);
      if (error.status && error.status < 500) return json({ code: error.code ?? 'refused', error: error.message }, 400);
      throw new Error(error.message);
    }
    return json({ ok: true });
  } catch (err) {
    console.error('[account-signup]', err instanceof Error ? err.message : String(err));
    return json({ code: 'server_error', error: 'Something went wrong. Please try again.' }, 500);
  }
}));
