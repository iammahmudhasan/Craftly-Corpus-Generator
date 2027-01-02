# Runbook: auth emails, SMTP and the custom domain

Supabase Auth sends every account email (sign-up, invite, magic link, password
reset, email change, verification code, and the security notices). Craftly keeps
the subjects, bodies and email settings in one place:
`scripts/lib/auth-email-templates.mjs`. `scripts/lib/auth-email.checks.mjs` checks
them in CI (`npm run test:sync`).

## Templates and settings

```bash
node scripts/auth-emails.mjs --preview /tmp/emails      # HTML previews with sample values
node scripts/auth-emails.mjs --print-patch              # the exact Management API body
SUPABASE_ACCESS_TOKEN=… node scripts/auth-emails.mjs --apply
```

`--apply` sends `PATCH /v1/projects/<ref>/config/auth` with:

- all 13 subjects and bodies: in English. They have no images
  or remote assets, a button plus a plain fallback link, a hidden preheader, and
  a footer naming the receiving address and warning never to share the link or
  code;
- `mailer_otp_exp` = 30 minutes (links and codes);
- secure email change on (both the old and the new address confirm);
- a new password needs the old one (`security_update_password_require_current_password`), except
  after a reset link, which is the only way the website changes one (`docs/decisions/0077`);
- `security_sb_forwarded_for_enabled`: our function names the member's address, so nobody uses up the sign-ins of all (`docs/decisions/0081`);
- the addresses a link in an email may lead to (`uri_allow_list`);
- security notices on: password changed, email changed, two-step method added
  or removed, sign-in method linked or unlinked.

Edit the templates file, preview, run `npm run test:sync`, commit, then
`--apply`. A change made only in the dashboard is overwritten by the next apply.

**Free plan:** Supabase refuses subject and body changes (`entitlement_required`)
until custom SMTP is on. Until then, run `--apply --settings-only`: the settings
above are live this way since 2026-12-18. After SMTP is set up, run `--apply` to
send the templates.

Redirects: the Site URL is `https://workspace.craftlyrobot.com`. Only it and
`https://workspace.craftlyrobot.com/**` belong in the redirect allow-list. On 2 January 2027 the
list still held two `vercel.app` entries, one with a `*` inside the name; anybody can register such
a name and would receive the link's session. `--apply` takes them out.

Left off on purpose:

- **Require reauthentication for a password change:** it sends a code by email, and a reset link
  older than a day would ask for it.
- **Email rate limit:** with Supabase's built-in mailer it cannot be raised.
  Raise it after custom SMTP is on.

## Custom SMTP (required for real use)

Password resets and account recovery (`docs/decisions/0021`) reach members only with it.
After it is on, run `--apply`: the recovery email needs its template, because Supabase's
default one carries a link and no code.

Without custom SMTP, Supabase sends through its test mailer. That mailer is
limited to a few emails an hour, may only deliver to project team members, and
arrives from a generic sender. To send as `Craftly <no-reply@craftlyrobot.com>`:

1. Create an account with an email provider. Resend is recommended: it has a
   Supabase integration and a free tier. Add the domain `craftlyrobot.com`.
2. In Cloudflare → DNS, add the records the provider shows: the DKIM records,
   SPF (`TXT`) and the bounce `MX`. Then add DMARC:
   `TXT _dmarc  "v=DMARC1; p=quarantine; rua=mailto:<an inbox you read>"`.
   Set every record to **DNS only**. Wait until the provider shows the domain as
   verified.
3. In the Supabase dashboard → Authentication → **SMTP Settings**, turn on custom
   SMTP:
   - host and port from the provider (Resend: `smtp.resend.com`, port `465`);
   - user (Resend: `resend`);
   - password = the provider's API key, typed in the dashboard only, never in a
     chat, commit or ticket;
   - sender `no-reply@craftlyrobot.com`, name `Craftly`.
4. Authentication → Rate Limits: raise **emails per hour** (for example to 100).
5. Send yourself a password reset and check that it lands in the inbox, not spam.

## Custom domain `workspace.craftlyrobot.com`

Already done (2026-12-22), next to the old address: R2 CORS on `craftly-corpus-archives`,
the Supabase redirect list, and `SITE_ORIGINS` for passkeys (`account-verify/passkeys.ts`).

In this order:

1. **Cloudflare → Turnstile** → the widget → Hostnames: add `workspace.craftlyrobot.com` and keep
   the old one. Without it the captcha fails and nobody can sign in on the new address.
2. **Vercel** → project → Settings → Domains → add `workspace.craftlyrobot.com` to Production.
   Note the CNAME target it shows (and a `_vercel` TXT record, if it asks for one).
3. **Cloudflare → DNS**: `CNAME`, name `workspace`, that target, **DNS only** (grey cloud), so
   Vercel can issue the certificate. Wait for "Valid Configuration" in Vercel.
4. Test on the new address: sign in, upload, password reset.
5. **Supabase**: Site URL `https://workspace.craftlyrobot.com`; the function secret
   `PROMPT_SITE_URL` to the same. **Vercel**: `VITE_PUBLIC_SITE_URL`, if set, then redeploy.
6. **Repository**: replace the old address (`git grep craftly-corpus-generator.vercel.app`).
7. The old Vercel address redirects (308) to the new one since 2026-12-22, in `vercel.json`, and since
   January 2027 so does every other `vercel.app` name of the project, also the one of each deploy. Do
   not delete the old one in Vercel: downloaded CLI scripts and old links still use it.

Bound to the address, so each member does it once more: signing in, passkeys, allowing
notifications, installing the app. Uploads still waiting in a browser stay on the old address:
pick those files again on the new one.
