// Second copy of every archive, and of each nightly database backup, in the locked bucket
// R2_VAULT_BUCKET. The lock rule on that bucket refuses deletes and overwrites, so a leaked
// key or a wrong delete cannot remove these copies. Bytes are copied inside R2; before the
// copy the source, and after it the copy, must match the recorded size and SHA-256.
// The key carries the hash, so new bytes under an old name never meet a locked object.

import { r2CopyToVault, r2Head, r2VaultConfigured, r2VaultHead, type R2Head } from '../_shared/r2_store.ts';
import { hexToBase64 } from '../_shared/r2_sigv4.ts';

const BUDGET_MS = 100_000;
// Each item costs three signed requests; 500 in one run hit the edge CPU limit.
const BATCH = 150;
const CONCURRENCY = 8;

interface VaultItem {
  name: string;
  size_bytes: number;
  sha256: string;
}

export function vaultKey(name: string, sha256: string): string {
  return `archives/${name.replace(/\.zip$/, '')}.${sha256}.zip`;
}

function matches(head: R2Head, item: VaultItem): boolean {
  return head.exists && head.size === Number(item.size_bytes) &&
    (head.sha256Base64 === null || head.sha256Base64 === hexToBase64(item.sha256));
}

async function copyOne(item: VaultItem): Promise<string | null> {
  const key = vaultKey(item.name, item.sha256);
  const source = await r2Head(item.name);
  if (!matches(source, item)) {
    // The main copy is gone or changed: an earlier good vault copy still counts.
    if (matches(await r2VaultHead(key), item)) return null;
    return source.exists ? 'the main copy differs from its record' : 'the main copy is missing';
  }
  const copied = await r2CopyToVault(item.name, key);
  if (matches(await r2VaultHead(key), item)) return null; // also when it was already there, locked
  return copied.ok ? 'the vault copy differs' : `copy failed: ${copied.error}`;
}

/** Last night's encrypted backup and its checksum file, once each. */
async function copyBackups(nowMs: number): Promise<{ copied: number; errors: string[] }> {
  const out = { copied: 0, errors: [] as string[] };
  for (const day of [0, 1]) {
    const date = new Date(nowMs - day * 86_400_000).toISOString().slice(0, 10);
    for (const suffix of ['', '.sha256']) {
      const key = `db-backups/daily/craftly-${date}.dump.gpg${suffix}`;
      try {
        if ((await r2VaultHead(key)).exists) continue;
        const source = await r2Head(key);
        if (!source.exists) continue; // not made yet; backup_fresh reports a missing backup
        const res = await r2CopyToVault(key, key);
        if (!res.ok || (await r2VaultHead(key)).size !== source.size) out.errors.push(`${key}: ${res.error ?? 'size differs'}`);
        else out.copied++;
      } catch (err) {
        out.errors.push(`${key}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return out;
}

// deno-lint-ignore no-explicit-any
export async function handleVaultSync(supabaseAdmin: any) {
  const started = Date.now();
  if (!r2VaultConfigured()) return { ok: true, skipped: 'R2_VAULT_BUCKET is not set' };
  const { data, error } = await supabaseAdmin.rpc('list_r2_vault_candidates', { p_limit: BATCH });
  if (error) return { ok: false, failed: 1, error: `candidate listing failed: ${error.message}` };
  const items = (data ?? []) as VaultItem[];
  const done: { name: string; sha256: string }[] = [];
  const failures: { name: string; reason: string }[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length && Date.now() - started < BUDGET_MS) {
      const item = items[cursor++];
      const reason = await copyOne(item).catch((err) => (err instanceof Error ? err.message : String(err)));
      if (reason) failures.push({ name: item.name, reason });
      else done.push({ name: item.name, sha256: item.sha256 });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  let marked = 0;
  if (done.length > 0) {
    const { data: n, error: markErr } = await supabaseAdmin.rpc('mark_r2_objects_vaulted', { p_items: done });
    if (markErr) failures.push({ name: '*', reason: `mark failed: ${markErr.message}` });
    else marked = Number(n) || 0;
  }
  const backups = await copyBackups(started);
  const failed = failures.length + backups.errors.length;
  return {
    ok: failed === 0,
    candidates: items.length,
    vaulted: marked,
    backups_copied: backups.copied,
    failed,
    failures: [...failures.slice(0, 20), ...backups.errors.map((reason) => ({ name: 'backup', reason }))],
    ms: Date.now() - started,
  };
}
