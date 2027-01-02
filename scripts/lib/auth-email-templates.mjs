/**
 * Supabase Auth email templates for Craftly: one source of truth for every
 * subject and body (English). `scripts/auth-emails.mjs`
 * renders previews and pushes them to the project with the Management API.
 *
 * Go template variables come from Supabase Auth: {{ .ConfirmationURL }},
 * {{ .Token }}, {{ .Email }}, {{ .NewEmail }}, {{ .OldEmail }},
 * {{ .FactorType }}, {{ .Provider }}. No images or remote assets: many mail
 * apps block them, so the wordmark is plain styled text.
 */

/** Minutes a sign-up, reset, magic or invite link stays valid (mailer_otp_exp). */
export const LINK_VALID_MINUTES = 30;

const INK = '#09090b';
const MUTED = '#52525b';
const LINE = '#e4e4e7';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function button(url, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px"><tr><td style="background:${INK};border-radius:8px">`
    + `<a href="${url}" style="display:inline-block;padding:13px 26px;font:600 15px ${FONT};color:#ffffff;text-decoration:none">${label}</a>`
    + '</td></tr></table>'
    + `<p style="margin:12px 0 0;font:13px/1.5 ${FONT};color:${MUTED}">If the button does not work, open this link:<br>`
    + `<a href="${url}" style="color:${INK};word-break:break-all">${url}</a></p>`;
}

function code(token) {
  return `<p style="margin:24px 0 8px;font:700 30px/1 'SFMono-Regular',Consolas,monospace;letter-spacing:6px;color:${INK}">${token}</p>`;
}

const para = (text) => `<p style="margin:0 0 12px;font:15px/1.6 ${FONT};color:${INK}">${text}</p>`;

/** Full HTML email: hidden preheader, wordmark, text, button or code, footer. */
export function layout({ preheader, title, text, action = '' }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>`
    + `<body style="margin:0;padding:0;background:#f4f4f5">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 12px"><tr><td align="center">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:12px">`
    + `<tr><td style="padding:22px 32px;border-bottom:1px solid ${LINE}"><span style="font:800 20px ${FONT};letter-spacing:-0.4px;color:${INK}">Craftly</span>`
    + `<span style="font:13px ${FONT};color:${MUTED}">&nbsp;&nbsp;Workspace</span></td></tr>`
    + `<tr><td style="padding:28px 32px"><h1 style="margin:0 0 14px;font:700 21px/1.35 ${FONT};color:${INK}">${title}</h1>${text.map(para).join('')}${action}</td></tr>`
    + `<tr><td style="padding:18px 32px;background:#fafafa;border-top:1px solid ${LINE};border-radius:0 0 12px 12px">`
    + `<p style="margin:0;font:12px/1.6 ${FONT};color:${MUTED}">Sent automatically to {{ .Email }} for a Craftly account; please do not reply. Never share this link or code with anyone — Craftly will never ask for it.</p>`
    + '</td></tr></table></td></tr></table></body></html>';
}

const MINS = LINK_VALID_MINUTES;
const IGNORE_EN = 'If you did not ask for this, ignore this email; nothing changes on your account.';
const ALERT_EN = 'If this was not you, change your password now and tell your Craftly admin.';

/**
 * key → { subject, html }. Keys are the Supabase config suffixes:
 * mailer_subjects_<key> and mailer_templates_<key>_content.
 */
export const AUTH_EMAILS = {
  confirmation: {
    subject: 'Craftly: Confirm your email',
    html: layout({
      preheader: 'Confirm your email to activate your Craftly account',
      action: button('{{ .ConfirmationURL }}', 'Confirm email'),
      title: 'Welcome to Craftly — confirm your email',
      text: ['Use the button below to activate your Craftly account.', `The link works for ${MINS} minutes. ${IGNORE_EN}`],
    }),
  },
  invite: {
    subject: 'You are invited to Craftly',
    html: layout({
      preheader: 'Join the Craftly Workspace',
      action: button('{{ .ConfirmationURL }}', 'Accept invite'),
      title: 'You are invited to Craftly',
      text: ['You have been invited to the Craftly Workspace. Use the button below to create your account, then choose a password of at least 12 characters.', `The link works for ${MINS} minutes. If you did not expect this invite, ignore it.`],
    }),
  },
  magic_link: {
    // Sent to verify an address and for account recovery (docs/decisions/0021, 0022): a code, no link that signs in.
    subject: 'Your Craftly code: {{ .Token }}',
    html: layout({
      preheader: 'Your Craftly code',
      action: code('{{ .Token }}'),
      title: 'Your code',
      text: ['Enter the code below in Craftly to verify your email or to recover your account.', `The code works for ${MINS} minutes. If you did not ask for it, someone knows your password: change it now.`],
    }),
  },
  recovery: {
    subject: 'Craftly: Reset your password',
    html: layout({
      preheader: 'Choose a new Craftly password',
      action: button('{{ .ConfirmationURL }}', 'Reset password'),
      title: 'Reset your password',
      text: ['We received a request to reset the password of your Craftly account. Use the button below to choose a new one (at least 12 characters).', `The link works for ${MINS} minutes. ${IGNORE_EN} Your current password stays active.`],
    }),
  },
  email_change: {
    subject: 'Craftly: Confirm your new email',
    html: layout({
      preheader: 'Confirm the change of your Craftly email',
      action: button('{{ .ConfirmationURL }}', 'Confirm change'),
      title: 'Confirm your new email address',
      text: ['A request was made to change your Craftly email from {{ .Email }} to {{ .NewEmail }}. For your security, both addresses must confirm.', `The link works for ${MINS} minutes. ${ALERT_EN}`],
    }),
  },
  reauthentication: {
    subject: 'Craftly verification code: {{ .Token }}',
    html: layout({
      preheader: 'Your Craftly verification code',
      action: code('{{ .Token }}'),
      title: 'Your verification code',
      text: ['Enter the code below in Craftly to confirm a sensitive action.', `The code works for ${MINS} minutes. ${IGNORE_EN}`],
    }),
  },
  password_changed_notification: {
    subject: 'Craftly: Password changed',
    html: layout({
      preheader: 'Your Craftly password was changed',
      title: 'Your password was changed',
      text: ['The password of your Craftly account was just changed.', 'If this was not you, reset it now with "Forgot password" and tell your Craftly admin.'],
    }),
  },
  email_changed_notification: {
    subject: 'Craftly: Email changed',
    html: layout({
      preheader: 'Your Craftly email was changed',
      title: 'Your email address was changed',
      text: ['The email of your Craftly account was changed from {{ .OldEmail }} to {{ .Email }}.', 'If this was not you, tell your Craftly admin now.'],
    }),
  },
  phone_changed_notification: {
    subject: 'Craftly: Phone number changed',
    html: layout({
      preheader: 'Your Craftly phone number was changed',
      title: 'Your phone number was changed',
      text: ['The phone number of your Craftly account was changed from {{ .OldPhone }} to {{ .Phone }}.', ALERT_EN],
    }),
  },
  mfa_factor_enrolled_notification: {
    subject: 'Craftly: Verification method added',
    html: layout({
      preheader: 'A two-step method was added',
      title: 'A verification method was added',
      text: ['A new two-step verification method ({{ .FactorType }}) was added to your Craftly account. Sign-ins will now ask for its code.', ALERT_EN],
    }),
  },
  mfa_factor_unenrolled_notification: {
    subject: 'Craftly: Verification method removed',
    html: layout({
      preheader: 'A two-step method was removed',
      title: 'A verification method was removed',
      text: ['A two-step verification method ({{ .FactorType }}) was removed from your Craftly account. Admin accounts lose admin access until an authenticator is added again.', ALERT_EN],
    }),
  },
  identity_linked_notification: {
    subject: 'Craftly: Sign-in method linked',
    html: layout({
      preheader: 'A new sign-in method was linked',
      title: 'A new sign-in method was linked',
      text: ['Your {{ .Provider }} account can now sign in to the Craftly account of {{ .Email }}.', ALERT_EN],
    }),
  },
  identity_unlinked_notification: {
    subject: 'Craftly: Sign-in method removed',
    html: layout({
      preheader: 'A sign-in method was removed',
      title: 'A sign-in method was removed',
      text: ['Your {{ .Provider }} account can no longer sign in to the Craftly account of {{ .Email }}.', ALERT_EN],
    }),
  },
};

/** Security settings applied with the templates (see docs/runbooks/auth-email.md). */
export const AUTH_EMAIL_SETTINGS = {
  mailer_otp_exp: LINK_VALID_MINUTES * 60,
  mailer_secure_email_change_enabled: true,
  // Whoever finds an open screen cannot set a password of their own. A reset link is not asked (docs/decisions/0077).
  security_update_password_require_current_password: true,
  // Our function says whose request it is, so the limits of Supabase Auth count per member (docs/decisions/0081).
  security_sb_forwarded_for_enabled: true,
  // Where a link in an email may lead. Nothing under vercel.app: anybody can register a name there.
  uri_allow_list: 'https://workspace.craftlyrobot.com,https://workspace.craftlyrobot.com/**',
  mailer_notifications_password_changed_enabled: true,
  mailer_notifications_email_changed_enabled: true,
  mailer_notifications_mfa_factor_enrolled_enabled: true,
  mailer_notifications_mfa_factor_unenrolled_enabled: true,
  mailer_notifications_identity_linked_enabled: true,
  mailer_notifications_identity_unlinked_enabled: true,
};

/** Supabase Management API body: every subject, template and setting. */
export function authConfigPatch() {
  const body = { ...AUTH_EMAIL_SETTINGS };
  for (const [key, { subject, html }] of Object.entries(AUTH_EMAILS)) {
    body[`mailer_subjects_${key}`] = subject;
    body[`mailer_templates_${key}_content`] = html;
  }
  return body;
}
