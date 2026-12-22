/**
 * Supabase Auth email templates for Craftly: one source of truth for every
 * subject and body (Bangla first, then English). `scripts/auth-emails.mjs`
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
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans Bengali','Hind Siliguri',Arial,sans-serif";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function button(url, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px"><tr><td style="background:${INK};border-radius:8px">`
    + `<a href="${url}" style="display:inline-block;padding:13px 26px;font:600 15px ${FONT};color:#ffffff;text-decoration:none">${label}</a>`
    + '</td></tr></table>'
    + `<p style="margin:12px 0 0;font:13px/1.5 ${FONT};color:${MUTED}">বোতাম কাজ না করলে এই লিংকটি ব্রাউজারে খুলুন · If the button does not work, open this link:<br>`
    + `<a href="${url}" style="color:${INK};word-break:break-all">${url}</a></p>`;
}

function code(token) {
  return `<p style="margin:24px 0 8px;font:700 30px/1 'SFMono-Regular',Consolas,monospace;letter-spacing:6px;color:${INK}">${token}</p>`;
}

const para = (text) => `<p style="margin:0 0 12px;font:15px/1.6 ${FONT};color:${INK}">${text}</p>`;
const note = (text) => `<p style="margin:16px 0 0;font:13px/1.6 ${FONT};color:${MUTED}">${text}</p>`;

/** Full HTML email: hidden preheader, wordmark, Bangla block, English block, footer. */
export function layout({ preheader, bnTitle, bn, enTitle, en, action = '' }) {
  return `<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(enTitle)}</title></head>`
    + `<body style="margin:0;padding:0;background:#f4f4f5">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 12px"><tr><td align="center">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:12px">`
    + `<tr><td style="padding:22px 32px;border-bottom:1px solid ${LINE}"><span style="font:800 20px ${FONT};letter-spacing:-0.4px;color:${INK}">Craftly</span>`
    + `<span style="font:13px ${FONT};color:${MUTED}">&nbsp;&nbsp;Corpus Workspace</span></td></tr>`
    + `<tr><td style="padding:28px 32px 8px" lang="bn"><h1 style="margin:0 0 14px;font:700 21px/1.35 ${FONT};color:${INK}">${bnTitle}</h1>${bn.map(para).join('')}${action}</td></tr>`
    + `<tr><td style="padding:20px 32px 28px" lang="en"><div style="border-top:1px solid ${LINE};padding-top:20px">`
    + `<h2 style="margin:0 0 12px;font:700 17px/1.35 ${FONT};color:${INK}">${enTitle}</h2>${en.map(para).join('')}</div></td></tr>`
    + `<tr><td style="padding:18px 32px;background:#fafafa;border-top:1px solid ${LINE};border-radius:0 0 12px 12px">`
    + `<p style="margin:0;font:12px/1.6 ${FONT};color:${MUTED}">এই ইমেইলটি {{ .Email }} ঠিকানায় Craftly অ্যাকাউন্টের জন্য স্বয়ংক্রিয়ভাবে পাঠানো হয়েছে; উত্তর দেবেন না। কখনো কারও সাথে এই লিংক বা কোড শেয়ার করবেন না — Craftly কখনো তা চাইবে না।<br>`
    + `Sent automatically to {{ .Email }} for a Craftly account; please do not reply. Never share this link or code with anyone — Craftly will never ask for it.</p>`
    + '</td></tr></table></td></tr></table></body></html>';
}

const MINS = LINK_VALID_MINUTES;
const BN_MINS = String(LINK_VALID_MINUTES).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
const IGNORE_BN = 'আপনি এটি না চাইলে ইমেইলটি উপেক্ষা করুন; আপনার অ্যাকাউন্টে কিছুই বদলাবে না।';
const IGNORE_EN = 'If you did not ask for this, ignore this email; nothing changes on your account.';
const ALERT_BN = 'এটি আপনি না করে থাকলে এখনই পাসওয়ার্ড বদলান এবং আপনার Craftly অ্যাডমিনকে জানান।';
const ALERT_EN = 'If this was not you, change your password now and tell your Craftly admin.';

/**
 * key → { subject, html }. Keys are the Supabase config suffixes:
 * mailer_subjects_<key> and mailer_templates_<key>_content.
 */
export const AUTH_EMAILS = {
  confirmation: {
    subject: 'Craftly: ইমেইল নিশ্চিত করুন · Confirm your email',
    html: layout({
      preheader: 'Craftly অ্যাকাউন্ট চালু করতে ইমেইল নিশ্চিত করুন · Confirm your email to activate your Craftly account',
      bnTitle: 'Craftly-তে স্বাগতম! ইমেইল নিশ্চিত করুন',
      bn: ['আপনার Craftly অ্যাকাউন্ট চালু করতে নিচের বোতামে চাপুন।', `লিংকটি ${BN_MINS} মিনিট কাজ করবে। ${IGNORE_BN}`],
      action: button('{{ .ConfirmationURL }}', 'ইমেইল নিশ্চিত করুন · Confirm email'),
      enTitle: 'Welcome to Craftly — confirm your email',
      en: ['Use the button above to activate your Craftly account.', `The link works for ${MINS} minutes. ${IGNORE_EN}`],
    }),
  },
  invite: {
    subject: 'Craftly-তে আপনাকে আমন্ত্রণ · You are invited to Craftly',
    html: layout({
      preheader: 'Craftly Corpus Workspace-এ যোগ দিন · Join the Craftly Corpus Workspace',
      bnTitle: 'Craftly-তে যোগ দেওয়ার আমন্ত্রণ',
      bn: ['আপনাকে Craftly Corpus Workspace-এ আমন্ত্রণ জানানো হয়েছে। অ্যাকাউন্ট খুলতে নিচের বোতামে চাপুন, তারপর একটি পাসওয়ার্ড (অন্তত ১২ অক্ষর) বেছে নিন।', `লিংকটি ${BN_MINS} মিনিট কাজ করবে। আমন্ত্রণটি অপ্রত্যাশিত হলে উপেক্ষা করুন।`],
      action: button('{{ .ConfirmationURL }}', 'আমন্ত্রণ গ্রহণ করুন · Accept invite'),
      enTitle: 'You are invited to Craftly',
      en: ['You have been invited to the Craftly Corpus Workspace. Use the button above to create your account, then choose a password of at least 12 characters.', `The link works for ${MINS} minutes. If you did not expect this invite, ignore it.`],
    }),
  },
  magic_link: {
    // Sent only for account recovery (docs/decisions/0021): a code to type, no link that signs in.
    subject: 'Craftly রিকভারি কোড: {{ .Token }} · Recovery code',
    html: layout({
      preheader: 'আপনার অ্যাকাউন্ট রিকভারি কোড · Your account recovery code',
      bnTitle: 'অ্যাকাউন্ট রিকভারি কোড',
      bn: ['আপনার অ্যাকাউন্টের সাইন-ইন যাচাই রিসেট করতে নিচের কোডটি Craftly-তে লিখুন।'],
      action: code('{{ .Token }}') + note(`কোডটি ${BN_MINS} মিনিট কাজ করবে। আপনি এটি না চেয়ে থাকলে কেউ আপনার পাসওয়ার্ড জানে: এখনই পাসওয়ার্ড বদলান।`),
      enTitle: 'Your account recovery code',
      en: ['Enter the code above in Craftly to reset the sign-in verification of your account.', `The code works for ${MINS} minutes. If you did not ask for it, someone knows your password: change it now.`],
    }),
  },
  recovery: {
    subject: 'Craftly: পাসওয়ার্ড রিসেট · Reset your password',
    html: layout({
      preheader: 'নতুন পাসওয়ার্ড বেছে নিন · Choose a new Craftly password',
      bnTitle: 'পাসওয়ার্ড রিসেট',
      bn: ['আপনার Craftly অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার অনুরোধ পেয়েছি। নতুন পাসওয়ার্ড (অন্তত ১২ অক্ষর) বেছে নিতে নিচের বোতামে চাপুন।', `লিংকটি ${BN_MINS} মিনিট কাজ করবে। ${IGNORE_BN} আপনার বর্তমান পাসওয়ার্ডই চালু থাকবে।`],
      action: button('{{ .ConfirmationURL }}', 'নতুন পাসওয়ার্ড দিন · Reset password'),
      enTitle: 'Reset your password',
      en: ['We received a request to reset the password of your Craftly account. Use the button above to choose a new one (at least 12 characters).', `The link works for ${MINS} minutes. ${IGNORE_EN} Your current password stays active.`],
    }),
  },
  email_change: {
    subject: 'Craftly: নতুন ইমেইল নিশ্চিত করুন · Confirm your new email',
    html: layout({
      preheader: 'ইমেইল বদল নিশ্চিত করুন · Confirm the change of your Craftly email',
      bnTitle: 'ইমেইল বদল নিশ্চিত করুন',
      bn: ['আপনার Craftly অ্যাকাউন্টের ইমেইল {{ .Email }} থেকে {{ .NewEmail }}-এ বদলানোর অনুরোধ এসেছে। নিরাপত্তার জন্য পুরনো ও নতুন দুই ঠিকানাতেই নিশ্চিত করতে হবে।', `লিংকটি ${BN_MINS} মিনিট কাজ করবে। ${ALERT_BN}`],
      action: button('{{ .ConfirmationURL }}', 'বদল নিশ্চিত করুন · Confirm change'),
      enTitle: 'Confirm your new email address',
      en: ['A request was made to change your Craftly email from {{ .Email }} to {{ .NewEmail }}. For your security, both addresses must confirm.', `The link works for ${MINS} minutes. ${ALERT_EN}`],
    }),
  },
  reauthentication: {
    subject: 'Craftly যাচাই কোড: {{ .Token }} · Verification code',
    html: layout({
      preheader: 'আপনার Craftly যাচাই কোড · Your Craftly verification code',
      bnTitle: 'আপনার যাচাই কোড',
      bn: ['একটি সংবেদনশীল কাজ নিশ্চিত করতে নিচের কোডটি Craftly-তে লিখুন।'],
      action: code('{{ .Token }}') + note(`কোডটি ${BN_MINS} মিনিট কাজ করবে। ${IGNORE_BN}`),
      enTitle: 'Your verification code',
      en: ['Enter the code above in Craftly to confirm a sensitive action.', `The code works for ${MINS} minutes. ${IGNORE_EN}`],
    }),
  },
  password_changed_notification: {
    subject: 'Craftly: আপনার পাসওয়ার্ড বদলানো হয়েছে · Password changed',
    html: layout({
      preheader: 'আপনার Craftly পাসওয়ার্ড বদলানো হয়েছে · Your Craftly password was changed',
      bnTitle: 'পাসওয়ার্ড বদলানো হয়েছে',
      bn: ['আপনার Craftly অ্যাকাউন্টের পাসওয়ার্ড এইমাত্র বদলানো হয়েছে।', `${ALERT_BN.replace('এখনই পাসওয়ার্ড বদলান', 'এখনই "পাসওয়ার্ড ভুলে গেছি" দিয়ে রিসেট করুন')}`],
      enTitle: 'Your password was changed',
      en: ['The password of your Craftly account was just changed.', 'If this was not you, reset it now with "Forgot password" and tell your Craftly admin.'],
    }),
  },
  email_changed_notification: {
    subject: 'Craftly: অ্যাকাউন্টের ইমেইল বদলানো হয়েছে · Email changed',
    html: layout({
      preheader: 'আপনার Craftly ইমেইল বদলানো হয়েছে · Your Craftly email was changed',
      bnTitle: 'অ্যাকাউন্টের ইমেইল বদলানো হয়েছে',
      bn: ['আপনার Craftly অ্যাকাউন্টের ইমেইল {{ .OldEmail }} থেকে {{ .Email }}-এ বদলানো হয়েছে।', 'এটি আপনি না করে থাকলে এখনই আপনার Craftly অ্যাডমিনকে জানান।'],
      enTitle: 'Your email address was changed',
      en: ['The email of your Craftly account was changed from {{ .OldEmail }} to {{ .Email }}.', 'If this was not you, tell your Craftly admin now.'],
    }),
  },
  phone_changed_notification: {
    subject: 'Craftly: ফোন নম্বর বদলানো হয়েছে · Phone number changed',
    html: layout({
      preheader: 'আপনার Craftly ফোন নম্বর বদলানো হয়েছে · Your Craftly phone number was changed',
      bnTitle: 'ফোন নম্বর বদলানো হয়েছে',
      bn: ['আপনার Craftly অ্যাকাউন্টের ফোন নম্বর {{ .OldPhone }} থেকে {{ .Phone }}-এ বদলানো হয়েছে।', ALERT_BN],
      enTitle: 'Your phone number was changed',
      en: ['The phone number of your Craftly account was changed from {{ .OldPhone }} to {{ .Phone }}.', ALERT_EN],
    }),
  },
  mfa_factor_enrolled_notification: {
    subject: 'Craftly: নতুন যাচাই পদ্ধতি যোগ হয়েছে · Verification method added',
    html: layout({
      preheader: 'আপনার Craftly অ্যাকাউন্টে নতুন two-step যাচাই যোগ হয়েছে · A two-step method was added',
      bnTitle: 'নতুন যাচাই পদ্ধতি যোগ হয়েছে',
      bn: ['আপনার Craftly অ্যাকাউন্টে নতুন two-step যাচাই পদ্ধতি ({{ .FactorType }}) যোগ করা হয়েছে। এখন থেকে সাইন-ইনের সময় এর কোড লাগবে।', ALERT_BN],
      enTitle: 'A verification method was added',
      en: ['A new two-step verification method ({{ .FactorType }}) was added to your Craftly account. Sign-ins will now ask for its code.', ALERT_EN],
    }),
  },
  mfa_factor_unenrolled_notification: {
    subject: 'Craftly: একটি যাচাই পদ্ধতি সরানো হয়েছে · Verification method removed',
    html: layout({
      preheader: 'আপনার Craftly অ্যাকাউন্ট থেকে two-step যাচাই সরানো হয়েছে · A two-step method was removed',
      bnTitle: 'একটি যাচাই পদ্ধতি সরানো হয়েছে',
      bn: ['আপনার Craftly অ্যাকাউন্ট থেকে একটি two-step যাচাই পদ্ধতি ({{ .FactorType }}) সরানো হয়েছে। অ্যাডমিন অ্যাকাউন্টে আবার authenticator যোগ না করা পর্যন্ত অ্যাডমিন কাজ বন্ধ থাকবে।', ALERT_BN],
      enTitle: 'A verification method was removed',
      en: ['A two-step verification method ({{ .FactorType }}) was removed from your Craftly account. Admin accounts lose admin access until an authenticator is added again.', ALERT_EN],
    }),
  },
  identity_linked_notification: {
    subject: 'Craftly: নতুন সাইন-ইন পদ্ধতি যুক্ত হয়েছে · Sign-in method linked',
    html: layout({
      preheader: 'আপনার Craftly অ্যাকাউন্টে নতুন সাইন-ইন পদ্ধতি · A new sign-in method was linked',
      bnTitle: 'নতুন সাইন-ইন পদ্ধতি যুক্ত হয়েছে',
      bn: ['আপনার {{ .Provider }} অ্যাকাউন্ট এখন {{ .Email }}-এর Craftly অ্যাকাউন্টে সাইন ইন করতে পারবে।', ALERT_BN],
      enTitle: 'A new sign-in method was linked',
      en: ['Your {{ .Provider }} account can now sign in to the Craftly account of {{ .Email }}.', ALERT_EN],
    }),
  },
  identity_unlinked_notification: {
    subject: 'Craftly: একটি সাইন-ইন পদ্ধতি সরানো হয়েছে · Sign-in method removed',
    html: layout({
      preheader: 'আপনার Craftly অ্যাকাউন্ট থেকে একটি সাইন-ইন পদ্ধতি সরানো হয়েছে · A sign-in method was removed',
      bnTitle: 'একটি সাইন-ইন পদ্ধতি সরানো হয়েছে',
      bn: ['আপনার {{ .Provider }} অ্যাকাউন্ট দিয়ে আর {{ .Email }}-এর Craftly অ্যাকাউন্টে সাইন ইন করা যাবে না।', ALERT_BN],
      enTitle: 'A sign-in method was removed',
      en: ['Your {{ .Provider }} account can no longer sign in to the Craftly account of {{ .Email }}.', ALERT_EN],
    }),
  },
};

/** Security settings applied with the templates (see docs/runbooks/auth-email.md). */
export const AUTH_EMAIL_SETTINGS = {
  mailer_otp_exp: LINK_VALID_MINUTES * 60,
  mailer_secure_email_change_enabled: true,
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
