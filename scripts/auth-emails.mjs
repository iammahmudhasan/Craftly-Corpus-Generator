#!/usr/bin/env node
/**
 * Craftly auth emails (Supabase Auth): preview, inspect or apply.
 *
 *   node scripts/auth-emails.mjs --preview <dir>   write each email as HTML with sample values
 *   node scripts/auth-emails.mjs --print-patch     print the Management API PATCH body (JSON)
 *   SUPABASE_ACCESS_TOKEN=… node scripts/auth-emails.mjs --apply [--project <ref>] [--settings-only]
 *
 * --apply sends every subject, template and setting from
 * scripts/lib/auth-email-templates.mjs to PATCH /v1/projects/<ref>/config/auth.
 * On the free plan Supabase refuses template changes until custom SMTP is on;
 * --settings-only sends just the settings. Runbook: docs/runbooks/auth-email.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AUTH_EMAILS, AUTH_EMAIL_SETTINGS, authConfigPatch } from './lib/auth-email-templates.mjs';

const DEFAULT_PROJECT = 'vtvxsofkpbtreuzprfxg';
const SAMPLE = {
  ConfirmationURL: 'https://craftly-corpus-generator.vercel.app/#access_token=sample',
  Token: '48213907',
  Email: 'contributor@example.com',
  NewEmail: 'new-address@example.com',
  OldEmail: 'old-address@example.com',
  FactorType: 'totp',
  Provider: 'Google',
  Phone: '+8801700000000',
  OldPhone: '+8801800000000',
};

export function fillSample(text) {
  return text.replace(/\{\{\s*\.(\w+)\s*\}\}/g, (m, k) => SAMPLE[k] ?? m);
}

function patchBody() {
  return process.argv.includes('--settings-only') ? { ...AUTH_EMAIL_SETTINGS } : authConfigPatch();
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  if (process.argv.includes('--print-patch')) {
    process.stdout.write(`${JSON.stringify(patchBody())}\n`);
    return;
  }
  const previewDir = arg('--preview');
  if (previewDir) {
    fs.mkdirSync(previewDir, { recursive: true });
    for (const [key, { subject, html }] of Object.entries(AUTH_EMAILS)) {
      const page = fillSample(html).replace('<body', `<body data-subject="${fillSample(subject).replace(/"/g, '&quot;')}"`);
      fs.writeFileSync(path.join(previewDir, `${key}.html`), page);
    }
    console.log(`wrote ${Object.keys(AUTH_EMAILS).length} previews to ${previewDir}`);
    return;
  }
  if (process.argv.includes('--apply')) {
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) throw new Error('Set SUPABASE_ACCESS_TOKEN (a Supabase personal access token) to apply.');
    const ref = arg('--project') || DEFAULT_PROJECT;
    const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(patchBody()),
    });
    if (!res.ok) throw new Error(`Supabase answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    console.log(`applied ${Object.keys(AUTH_EMAILS).length} auth emails and settings to ${ref}`);
    return;
  }
  console.log('Usage: --preview <dir> | --print-patch | --apply [--project <ref>]');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
