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

- all 13 subjects and bodies: Bangla first, then English. They have no images
  or remote assets, a button plus a plain fallback link, a hidden preheader, and
  a footer naming the receiving address and warning never to share the link or
  code;
- `mailer_otp_exp` = 30 minutes (links and codes);
- secure email change on (both the old and the new address confirm);
- security notices on: password changed, email changed, two-step method added
  or removed, sign-in method linked or unlinked.

Edit the templates file, preview, run `npm run test:sync`, commit, then
`--apply`. A change made only in the dashboard is overwritten by the next apply.

**Free plan:** Supabase refuses subject and body changes (`entitlement_required`)
until custom SMTP is on. Until then, run `--apply --settings-only`: the settings
above are live this way since 2026-12-18. After SMTP is set up, run `--apply` to
send the templates.

Redirects: the Site URL is `https://craftly-corpus-generator.vercel.app`, and
`https://craftly-corpus-generator.vercel.app/**` is in the redirect allow-list
(both set 2026-12-18). Before that, links fell back to the team-only Vercel
address.

Left off on purpose:

- **Require reauthentication / current password for password change:** the
  website changes passwords only from the reset link (recovery session), and
  both options would block that flow.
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

1. **Vercel** → project → Settings → Domains → add `workspace.craftlyrobot.com`.
   Note the CNAME target it shows.
2. **Cloudflare** → DNS → add record: `CNAME`, name `workspace`, target from
   Vercel, proxy **DNS only** (grey cloud) so Vercel can issue the certificate.
3. **Cloudflare** → Turnstile → the widget → Hostnames: add
   `workspace.craftlyrobot.com`. Without this, the captcha fails and nobody can
   sign in on the new domain.
4. **Supabase**:
   - set Site URL to `https://workspace.craftlyrobot.com`;
   - add `https://workspace.craftlyrobot.com/**` to the redirect URLs;
   - if Vercel has the `VITE_PUBLIC_SITE_URL` variable, set it to the new
     address and redeploy.
5. **Repository:** replace the old `craftly-corpus-generator.vercel.app` address
   in the CLI download link (`src/features/cli/cli.controller.ts`), the
   contributor prompt (`public/Craftly-Task-Generator-Prompt.md`) and the R2
   health check (`supabase/functions/corpus-upload/storage_ops_routes.ts`).
