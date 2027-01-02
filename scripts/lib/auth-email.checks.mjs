/**
 * Checks for the Craftly auth emails (scripts/lib/auth-email-templates.mjs):
 * every Supabase email is defined, carries the link or code it needs, loads no
 * remote images or scripts, and the settings keep the notifications on and the
 * links short-lived. Run from verify-corpus-sync.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const KEYS = [
  'confirmation', 'invite', 'magic_link', 'recovery', 'email_change', 'reauthentication',
  'password_changed_notification', 'email_changed_notification', 'phone_changed_notification',
  'mfa_factor_enrolled_notification', 'mfa_factor_unenrolled_notification',
  'identity_linked_notification', 'identity_unlinked_notification',
];
const LINK_KEYS = ['confirmation', 'invite', 'recovery', 'email_change'];

export async function runAuthEmailChecks() {
  const mod = await import(pathToFileURL(path.resolve('scripts/lib/auth-email-templates.mjs')).href);
  const { AUTH_EMAILS, AUTH_EMAIL_SETTINGS, authConfigPatch, LINK_VALID_MINUTES } = mod;
  assert.deepEqual(Object.keys(AUTH_EMAILS).sort(), [...KEYS].sort(), 'every Supabase auth email has a template');
  for (const [key, { subject, html }] of Object.entries(AUTH_EMAILS)) {
    assert.ok(subject.includes('Craftly') && subject.length <= 90, `${key}: branded, short subject`);
    assert.ok(!/[\u0980-\u09FF]/.test(subject + html) && /<html lang="en">/.test(html), `${key}: in English`);
    assert.doesNotMatch(html, /<(img|script|link|iframe)\b/i, `${key}: no remote images or scripts`);
    assert.doesNotMatch(html.replace(/\{\{[^}]+\}\}/g, ''), /https?:\/\//, `${key}: no hard-coded URLs`);
    assert.match(html, /\{\{ \.Email \}\}/, `${key}: footer names the receiving address`);
    if (LINK_KEYS.includes(key)) assert.equal(html.split('{{ .ConfirmationURL }}').length - 1, 3, `${key}: button, fallback text and href`);
  }
  assert.match(AUTH_EMAILS.reauthentication.html, /\{\{ \.Token \}\}/);
  assert.match(AUTH_EMAILS.magic_link.html, /\{\{ \.Token \}\}/);
  assert.doesNotMatch(AUTH_EMAILS.magic_link.html, /ConfirmationURL/, 'the recovery mail has no link that signs in');
  assert.match(AUTH_EMAILS.email_change.html, /\{\{ \.NewEmail \}\}/);
  assert.match(AUTH_EMAILS.email_changed_notification.html, /\{\{ \.OldEmail \}\}/);
  assert.equal(AUTH_EMAIL_SETTINGS.mailer_otp_exp, LINK_VALID_MINUTES * 60);
  assert.ok(LINK_VALID_MINUTES <= 60, 'links expire within an hour');
  for (const k of ['password_changed', 'email_changed', 'mfa_factor_enrolled', 'mfa_factor_unenrolled', 'identity_linked', 'identity_unlinked']) {
    assert.equal(AUTH_EMAIL_SETTINGS[`mailer_notifications_${k}_enabled`], true, `${k} notification on`);
  }
  assert.equal(AUTH_EMAIL_SETTINGS.mailer_secure_email_change_enabled, true, 'both addresses confirm an email change');
  assert.equal(AUTH_EMAIL_SETTINGS.security_sb_forwarded_for_enabled, true, 'one member never uses up the sign-ins of all');
  assert.equal(AUTH_EMAIL_SETTINGS.security_update_password_require_current_password, true, 'an open screen cannot set a new password');
  assert.deepEqual(AUTH_EMAIL_SETTINGS.uri_allow_list.split(',').map((u) => new URL(u).host), Array(2).fill('workspace.craftlyrobot.com'), 'links lead to the workspace only');
  const patch = authConfigPatch();
  assert.equal(Object.keys(patch).filter((k) => k.startsWith('mailer_templates_')).length, KEYS.length);
  assert.ok(!Object.keys(patch).some((k) => /^smtp_|secret|api_key|_pass$/i.test(k)), 'the patch never carries SMTP credentials');
  const runbook = fs.readFileSync(path.resolve('docs/runbooks/auth-email.md'), 'utf8');
  assert.match(runbook, /scripts\/auth-emails\.mjs --apply/);
}
