#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatSerialFilename, loadEnvFile } from './craftly-corpus.mjs';

export function maskSecret(value) {
  const raw = String(value || '').trim();
  if (!raw) return '(empty)';
  if (raw.length <= 10) return `${raw.slice(0, 3)}*** (len=${raw.length})`;
  return `${raw.slice(0, 8)}...${raw.slice(-4)} (len=${raw.length})`;
}

export function resolveFunctionsBaseUrl({ supabaseUrl = '', corpusUrl = '' } = {}) {
  const cleanCorpus = String(corpusUrl || '').trim().replace(/\/+$/, '');
  if (cleanCorpus) {
    const idx = cleanCorpus.indexOf('/functions/v1');
    if (idx !== -1) {
      return `${cleanCorpus.slice(0, idx)}/functions/v1`;
    }
    return cleanCorpus;
  }
  const cleanSupabase = String(supabaseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanSupabase) return '';
  return `${cleanSupabase}/functions/v1`;
}

async function timedJsonRequest(fetchImpl, url, options = {}, timeoutMs = 15000) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
    const elapsedMs = Number((performance.now() - started).toFixed(1));
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      elapsed_ms: elapsedMs,
      json,
      raw_preview: json ? undefined : text.slice(0, 180),
      network_error: null,
    };
  } catch (err) {
    const elapsedMs = Number((performance.now() - started).toFixed(1));
    return {
      ok: false,
      status: 0,
      elapsed_ms: elapsedMs,
      json: null,
      raw_preview: undefined,
      network_error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runApiHealthCheck({
  env = process.env,
  envPath = path.resolve(process.cwd(), '.env'),
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  verifyDownload = true,
} = {}) {
  if (envPath && fs.existsSync(envPath)) {
    const targetEnv = env;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in targetEnv) || !String(targetEnv[key] || '').trim()) {
        targetEnv[key] = val;
      }
    }
  }

  const supabaseUrl = String(env.VITE_SUPABASE_URL || '').trim();
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY || '').trim();
  const corpusUrl = String(env.CRAFTLY_CORPUS_URL || '').trim();
  const cliKey = String(env.CRAFTLY_CLI_KEY || '').trim();
  const baseUrl = resolveFunctionsBaseUrl({ supabaseUrl, corpusUrl });

  const config = {
    env_file_exists: envPath ? fs.existsSync(envPath) : false,
    supabase_url: supabaseUrl || '(missing)',
    functions_base_url: baseUrl || '(missing)',
    anon_key: maskSecret(anonKey),
    cli_key: maskSecret(cliKey),
    cli_key_configured: Boolean(cliKey),
  };

  const checks = [];
  const warnings = [];

  if (!baseUrl) {
    return {
      ok: false,
      ready_for_authenticated_checks: false,
      config,
      checks,
      warnings: ['VITE_SUPABASE_URL or CRAFTLY_CORPUS_URL is missing in .env'],
    };
  }

  // 1. Public Auth settings / gateway reachability (uses VITE_SUPABASE_ANON_KEY when set)
  if (supabaseUrl && anonKey) {
    const authRes = await timedJsonRequest(
      fetchImpl,
      `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/settings`,
      { method: 'GET', headers: { apikey: anonKey } },
      timeoutMs
    );
    checks.push({
      name: 'supabase_auth_settings',
      endpoint: 'GET /auth/v1/settings',
      status: authRes.status,
      elapsed_ms: authRes.elapsed_ms,
      passed: authRes.ok && Boolean(authRes.json),
      detail: authRes.network_error || (authRes.ok ? 'Supabase Auth reachable with anon key' : authRes.json?.error || `HTTP ${authRes.status}`),
    });
  }

  // 2. Unauthenticated Edge Function auth-gate sanity check
  const gateRes = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-api?action=health`,
    { method: 'GET' },
    timeoutMs
  );
  checks.push({
    name: 'edge_auth_gate',
    endpoint: 'GET /corpus-api?action=health (no key)',
    status: gateRes.status,
    elapsed_ms: gateRes.elapsed_ms,
    passed: gateRes.status === 401,
    detail:
      gateRes.network_error ||
      (gateRes.status === 401
        ? 'Edge gateway reachable and properly rejecting unauthenticated callers (401)'
        : `Expected 401 without key, got HTTP ${gateRes.status}`),
  });

  if (!cliKey) {
    warnings.push(
      'CRAFTLY_CLI_KEY is empty in .env. Paste a generated cfk_live_... key from Admin -> CLI & Agent Access into .env and re-run `npm run check:api`.'
    );
    return {
      ok: checks.every((c) => c.passed),
      ready_for_authenticated_checks: false,
      config,
      checks,
      warnings,
    };
  }

  if (!cliKey.startsWith('cfk_')) {
    warnings.push('CRAFTLY_CLI_KEY does not start with `cfk_`; expected a Craftly CLI key (`cfk_live_...`).');
  }

  const authHeaders = {
    Authorization: `Bearer ${cliKey}`,
    'Content-Type': 'application/json',
  };

  // 3. corpus-api?action=health
  const apiHealth = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-api?action=health`,
    { method: 'GET', headers: authHeaders },
    timeoutMs
  );
  checks.push({
    name: 'corpus_api_health',
    endpoint: 'GET /corpus-api?action=health',
    status: apiHealth.status,
    elapsed_ms: apiHealth.elapsed_ms,
    passed: apiHealth.ok && apiHealth.json?.ok === true,
    detail: apiHealth.network_error || apiHealth.json?.service || apiHealth.json?.error || `HTTP ${apiHealth.status}`,
  });

  // 4. corpus-api?action=stats
  const statsRes = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-api?action=stats`,
    { method: 'GET', headers: authHeaders },
    timeoutMs
  );
  checks.push({
    name: 'corpus_api_stats',
    endpoint: 'GET /corpus-api?action=stats',
    status: statsRes.status,
    elapsed_ms: statsRes.elapsed_ms,
    passed: statsRes.ok && typeof statsRes.json?.total_count === 'number',
    detail:
      statsRes.network_error ||
      (statsRes.ok
        ? {
            total_count: statsRes.json?.total_count,
            highest_corpus_seq: statsRes.json?.highest_corpus_seq,
            queued_count: statsRes.json?.queued_count,
            completed_count: statsRes.json?.completed_count,
          }
        : statsRes.json?.error || `HTTP ${statsRes.status}`),
  });

  // 5. corpus-api?action=list&limit=3 (+ signed storage range check on first active item)
  const listRes = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-api?action=list&limit=3&order=desc`,
    { method: 'GET', headers: authHeaders },
    timeoutMs
  );
  const rawListRows = Array.isArray(listRes.json?.corpora)
    ? listRes.json.corpora
    : Array.isArray(listRes.json?.items)
      ? listRes.json.items
      : null;
  const sampleItems = rawListRows ?? [];
  const firstItem = sampleItems[0] || null;
  const storageMismatch = sampleItems.some((item) => {
    const seq = Number(item?.corpus_seq);
    if (!Number.isFinite(seq) || seq <= 0) return false;
    const expectedName = formatSerialFilename(seq);
    return item.filename !== expectedName || (item.storage_path && !String(item.storage_path).endsWith(`/${expectedName}`));
  });
  if (storageMismatch) {
    warnings.push('One or more sampled archives have filename/storage_path not yet aligned to canonical corpus_XXXXXX.zip.');
  }
  checks.push({
    name: 'corpus_api_list',
    endpoint: 'GET /corpus-api?action=list&limit=3&order=desc',
    status: listRes.status,
    elapsed_ms: listRes.elapsed_ms,
    passed: listRes.ok && rawListRows !== null,
    detail:
      listRes.network_error ||
      (listRes.ok && rawListRows !== null
        ? {
            returned_items: sampleItems.length,
            total_count: listRes.json?.total_count ?? null,
            has_more: Boolean(listRes.json?.has_more),
            sample_seq: firstItem?.corpus_seq ?? null,
            sample_filename: firstItem?.filename ?? null,
            sample_storage_path: firstItem?.storage_path ?? null,
          }
        : listRes.json?.error || `HTTP ${listRes.status} (missing corpora array)`),
  });

  // 5b. Verify signed download URL + Storage byte range (PK\x03\x04) when an item exists
  if (verifyDownload && firstItem?.corpus_seq) {
    const getRes = await timedJsonRequest(
      fetchImpl,
      `${baseUrl}/corpus-api?action=get&seq=${encodeURIComponent(String(firstItem.corpus_seq))}`,
      { method: 'GET', headers: authHeaders },
      timeoutMs
    );
    const signedUrl = getRes.json?.download_url;
    let storageCheckPassed = false;
    let storageStatus = getRes.status;
    let storageDetail = getRes.network_error || getRes.json?.error || 'Missing download_url';
    let totalElapsed = getRes.elapsed_ms;

    if (getRes.ok && typeof signedUrl === 'string' && signedUrl.startsWith('http')) {
      const dlStart = performance.now();
      try {
        const rangeRes = await fetchImpl(signedUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-3' },
        });
        totalElapsed = Number((getRes.elapsed_ms + (performance.now() - dlStart)).toFixed(1));
        storageStatus = rangeRes.status;
        const buf = new Uint8Array(await rangeRes.arrayBuffer());
        const isZipSig = buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b;
        storageCheckPassed = rangeRes.ok && isZipSig;
        storageDetail = storageCheckPassed
          ? `Signed Storage URL returned ZIP header PK (HTTP ${rangeRes.status}) for seq #${firstItem.corpus_seq}`
          : `Unexpected Storage response HTTP ${rangeRes.status} (bytes=${buf.length})`;
      } catch (err) {
        storageDetail = err instanceof Error ? err.message : String(err);
      }
    }

    checks.push({
      name: 'corpus_storage_signed_download',
      endpoint: `GET /corpus-api?action=get&seq=${firstItem.corpus_seq} + Storage Range`,
      status: storageStatus,
      elapsed_ms: totalElapsed,
      passed: storageCheckPassed,
      detail: storageDetail,
    });
  }

  // 6. training_queue & quality_queue checks
  for (const [name, action] of [
    ['corpus_api_training_queue', 'training_queue'],
    ['corpus_api_quality_queue', 'quality_queue'],
  ]) {
    const qRes = await timedJsonRequest(
      fetchImpl,
      `${baseUrl}/corpus-api?action=${action}&limit=3`,
      { method: 'GET', headers: authHeaders },
      timeoutMs
    );
    const qRows = Array.isArray(qRes.json?.corpora)
      ? qRes.json.corpora
      : Array.isArray(qRes.json?.items)
        ? qRes.json.items
        : null;
    checks.push({
      name,
      endpoint: `GET /corpus-api?action=${action}&limit=3`,
      status: qRes.status,
      elapsed_ms: qRes.elapsed_ms,
      passed: qRes.ok && qRows !== null,
      detail:
        qRes.network_error ||
        (qRes.ok && qRows !== null
          ? {
              returned_items: qRows.length,
              total_count: qRes.json?.total_count ?? null,
              has_more: Boolean(qRes.json?.has_more),
            }
          : qRes.json?.error || `HTTP ${qRes.status} (missing corpora array)`),
    });
  }

  // 7. corpus-cli?action=latest
  const cliLatest = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-cli?action=latest`,
    { method: 'GET', headers: authHeaders },
    timeoutMs
  );
  const cliLatestOk =
    cliLatest.ok || (cliLatest.status === 404 && /no .*corpus|not found|empty/i.test(JSON.stringify(cliLatest.json || {})));
  checks.push({
    name: 'corpus_cli_latest',
    endpoint: 'GET /corpus-cli?action=latest',
    status: cliLatest.status,
    elapsed_ms: cliLatest.elapsed_ms,
    passed: cliLatestOk,
    detail:
      cliLatest.network_error ||
      (cliLatest.ok
        ? { corpus_seq: cliLatest.json?.corpus_seq, filename: cliLatest.json?.filename }
        : cliLatest.json?.error || `HTTP ${cliLatest.status}`),
  });

  // 8. corpus-upload GET (coverage/gate plan) & contributors
  const uploadPlan = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-upload`,
    { method: 'GET', headers: authHeaders },
    timeoutMs
  );
  checks.push({
    name: 'corpus_upload_plan',
    endpoint: 'GET /corpus-upload',
    status: uploadPlan.status,
    elapsed_ms: uploadPlan.elapsed_ms,
    passed: uploadPlan.ok && typeof uploadPlan.json?.code === 'string',
    detail:
      uploadPlan.network_error ||
      (uploadPlan.ok
        ? {
            code: uploadPlan.json?.code,
            training_authorized: Boolean(uploadPlan.json?.training_authorized),
          }
        : uploadPlan.json?.code
          ? {
              code: uploadPlan.json.code,
              index_status: uploadPlan.json.index_status ?? null,
              error: uploadPlan.json.error || uploadPlan.json.next_action || `HTTP ${uploadPlan.status}`,
            }
          : uploadPlan.json?.error || `HTTP ${uploadPlan.status}`),
  });

  const contribRes = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-upload?action=contributors`,
    { method: 'GET', headers: authHeaders },
    timeoutMs
  );
  const contribRows = Array.isArray(contribRes.json?.contributors) ? contribRes.json.contributors : null;
  checks.push({
    name: 'corpus_upload_contributors',
    endpoint: 'GET /corpus-upload?action=contributors',
    status: contribRes.status,
    elapsed_ms: contribRes.elapsed_ms,
    passed: contribRes.ok && contribRows !== null,
    detail:
      contribRes.network_error ||
      (contribRes.ok && contribRows !== null
        ? { contributor_count: contribRows.length }
        : contribRes.json?.error || `HTTP ${contribRes.status}`),
  });

  // 9. corpus-upload align_serial_storage dry-run (checks if updated compaction/align code is deployed)
  const alignDryRun = await timedJsonRequest(
    fetchImpl,
    `${baseUrl}/corpus-upload?action=align_serial_storage`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ dry_run: true, limit: 5 }),
    },
    timeoutMs
  );
  const alignSupported = alignDryRun.ok && alignDryRun.json?.dry_run === true;
  if (!alignSupported && alignDryRun.status !== 0) {
    warnings.push(
      `POST /corpus-upload?action=align_serial_storage returned HTTP ${alignDryRun.status}; redeploy corpus-upload Edge Function if latest gapless alignment handler is not yet live.`
    );
  }
  checks.push({
    name: 'corpus_upload_align_dry_run',
    endpoint: 'POST /corpus-upload?action=align_serial_storage (dry_run)',
    status: alignDryRun.status,
    elapsed_ms: alignDryRun.elapsed_ms,
    passed: alignSupported,
    detail:
      alignDryRun.network_error ||
      (alignSupported
        ? {
            total_published: alignDryRun.json?.total_published ?? null,
            total_non_canonical_before: alignDryRun.json?.total_non_canonical_before ?? null,
            remaining_non_canonical:
              alignDryRun.json?.remaining_non_canonical ?? alignDryRun.json?.pending_count ?? 0,
            sample_checked: alignDryRun.json?.processed ?? 0,
            done: Boolean(alignDryRun.json?.done),
          }
        : alignDryRun.json?.error || alignDryRun.json?.code || `HTTP ${alignDryRun.status}`),
  });

  return {
    ok: checks.every((c) => c.passed),
    ready_for_authenticated_checks: true,
    config,
    checks,
    warnings,
  };
}

async function main() {
  loadEnvFile();
  const report = await runApiHealthCheck();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ready_for_authenticated_checks) {
    process.exitCode = 2;
  } else if (!report.ok) {
    process.exitCode = 1;
  }
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
