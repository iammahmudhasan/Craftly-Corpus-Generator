import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, supabaseUrl } from '../lib/supabase';
import { buildTrainingGuideSnippets } from '../lib/agentGuides';
import { fetchWithNetworkRetry, formatNetworkAwareError } from '../lib/networkRetry';
import type { CliApiKey } from '../types/database';
import {
  Terminal,
  Key,
  Copy,
  Check,
  Trash2,
  Ban,
  Plus,
  Loader2,
  AlertCircle,
  X,
  RefreshCw,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Globe,
  Lock,
  FolderSync,
} from 'lucide-react';

async function postCliKeysAction<T extends Record<string, unknown>>(
  uploadBaseUrl: string,
  action:
    | 'cli_keys_create'
    | 'cli_keys_copy'
    | 'cli_keys_revoke'
    | 'cli_keys_delete'
    | 'backfill_serial_storage',
  body: Record<string, unknown>,
  options: { retries?: number; fallbackError: string; timeoutMs?: number }
): Promise<T> {
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (sessionErr || !accessToken || !supabaseUrl) {
    throw new Error('Your session has expired or Supabase URL is missing. Please sign in again.');
  }

  const res = await fetchWithNetworkRetry(
    `${uploadBaseUrl}?action=${action}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    { retries: options.retries ?? 2, timeoutMs: options.timeoutMs }
  );
  const payload = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `${options.fallbackError} (HTTP ${res.status}).`);
  }
  return payload;
}

export const CliAccessCard: React.FC = () => {
  const { user, profile, isProfileLoading } = useAuth();
  const isAdmin =
    !(isProfileLoading && !profile) &&
    String(profile?.role || '').trim().toLowerCase() === 'admin';

  const [keys, setKeys] = useState<CliApiKey[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [keyLabel, setKeyLabel] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copyingKeyId, setCopyingKeyId] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [showQuickStartGuide, setShowQuickStartGuide] = useState(false);
  const [showModalGuide, setShowModalGuide] = useState(false);
  const [showRestApiGuide, setShowRestApiGuide] = useState(false);
  const [showReferenceGuide, setShowReferenceGuide] = useState(false);
  const [showSerialAlignTool, setShowSerialAlignTool] = useState(false);
  const [serialBackfillRunning, setSerialBackfillRunning] = useState(false);
  const [serialDryRunRunning, setSerialDryRunRunning] = useState(false);
  const [serialBackfillStatus, setSerialBackfillStatus] = useState<{
    totalPublished: number;
    remaining: number;
    renamedTotal: number;
    failedTotal: number;
    done: boolean;
    message?: string;
    samples?: { corpus_seq: number | null; previous_storage_path?: string; storage_path?: string }[];
  } | null>(null);
  const serialBackfillAbortRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const baseSupabaseOrigin = (supabaseUrl || 'https://your-project-id.supabase.co').replace(/\/+$/, '');
  const apiBaseUrl = `${baseSupabaseOrigin}/functions/v1/corpus-api`;
  const uploadBaseUrl = `${baseSupabaseOrigin}/functions/v1/corpus-upload`;

  const restApiSteps = [
    {
      id: 'api-1',
      num: '1',
      title: 'API 1 — Base URL & Auth Header',
      description: 'Export your corpus-api endpoint and Admin CLI key.',
      code: `export API_URL="${apiBaseUrl}"\nexport CLI_KEY="<YOUR_CLI_KEY>"`,
    },
    {
      id: 'api-2',
      num: '2',
      title: 'API 2 — Check Corpus Stats (Total Count & Latest Seq)',
      description: 'Inspect total_count, highest_corpus_seq, and archive storage totals.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=stats"`,
    },
    {
      id: 'api-3',
      num: '3',
      title: 'API 3 — Pull Training Queue (?action=training_queue)',
      description:
        'Dedicated endpoint for training runs: returns ONLY active non-trashed batches in the Training Queue (queued/processing), excluding completed and trashed archives.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=training_queue&limit=100"`,
    },
    {
      id: 'api-4',
      num: '4',
      title: 'API 4 — Testing / All Batches (?action=list&status=all) & Mark Completed',
      description:
        'Separate endpoints for pulling all active batches when testing, or marking trained batches completed after training finishes.',
      code: `# Testing across all active statuses (queued, processing, completed):\ncurl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=list&status=all&limit=100"\n\n# Mark trained batches completed:\ncurl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\\n  -d '{"batch_ids":["<BATCH_UUID>"]}' "$API_URL?action=complete"`,
    },
    {
      id: 'api-5',
      num: '5',
      title: 'API 5 — Fetch Latest Corpus & Signed Download URL',
      description: 'Retrieve metadata and a fresh signed download_url for the newest corpus.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=latest"`,
    },
    {
      id: 'api-6',
      num: '6',
      title: 'API 6 — Quality Check Queue, Fix & Promote (?action=quality_queue|quality_status|quality_replace|move_to_active)',
      description:
        'Pull contributor archives staged in Quality Check (with signed download URLs), compare against baseline, upload repaired ZIPs if needed, mark needs_fix/quality_passed, and promote back to Active.',
      code: `# Pull Quality Check queue with signed URLs:\ncurl -s -G -H "Authorization: Bearer $CLI_KEY" \\\n  --data-urlencode "action=quality_queue" \\\n  --data-urlencode "contributor=Mushfiqur" \\\n  --data-urlencode "limit=100" \\\n  "$API_URL"\n\n# Mark quality_passed (or needs_fix) & optionally move back to Active:\ncurl -s -X POST -H "Authorization: Bearer $CLI_KEY" -H "Content-Type: application/json" \\\n  -d '{"batch_ids":["<BATCH_UUID>"],"quality_status":"quality_passed","move_to_active":true}' \\\n  "$API_URL?action=quality_status"`,
    },
    {
      id: 'api-7',
      num: '7',
      title: 'API 7 — Contributor Quality & Augmentation Audit (?action=audit)',
      description:
        'Download & inspect live ZIP archives from Storage comparing a contributor or queue=quality_check against baseline uploads (V21 schema compliance, duplicate/near-duplicate rates, prefix templating, line/size bloat).',
      code: `curl -s -G -H "Authorization: Bearer $CLI_KEY" \\\n  --data-urlencode "action=audit" \\\n  --data-urlencode "queue=quality_check" \\\n  --data-urlencode "baseline=Mahmud Hasan" \\\n  --data-urlencode "target_limit=10" \\\n  --data-urlencode "baseline_limit=10" \\\n  "$API_URL"`,
    },
  ];

  const referenceSteps = [
    {
      id: 'ref-curl',
      num: '1',
      title: 'Invoke via curl (corpus-api / corpus-cli)',
      description:
        'Use Authorization: Bearer <YOUR_CLI_KEY> (cfk_live_...) with actions like ?action=stats, ?action=list&after_seq=100, or ?action=latest. You may include -H "apikey: <SUPABASE_ANON_KEY>" if required; verify_jwt = false lets your Craftly key authenticate inside the function.',
      code: `curl -s \\\n  -H "Authorization: Bearer cfk_live_<YOUR_CLI_KEY>" \\\n  "${apiBaseUrl}?action=stats"\n\ncurl -s \\\n  -H "Authorization: Bearer cfk_live_<YOUR_CLI_KEY>" \\\n  -H "apikey: <SUPABASE_ANON_KEY>" \\\n  "${apiBaseUrl}?action=list&after_seq=100"`,
    },
    {
      id: 'ref-sdk',
      num: '2',
      title: 'Invoke via fetch (JS) & urllib (Python)',
      description:
        'Replace publishable placeholder keys with your Craftly CLI key (cfk_live_...) when calling corpus-api or corpus-cli programmatically.',
      code: `// JavaScript / TypeScript (fetch)\nconst res = await fetch("${apiBaseUrl}?action=latest", {\n  headers: {\n    Authorization: "Bearer cfk_live_<YOUR_CLI_KEY>",\n    // Optional if calling Supabase gateway with anon apikey:\n    // apikey: "<SUPABASE_ANON_KEY>",\n  },\n});\nconst latest = await res.json();\n\n# Python (urllib)\nimport json, urllib.request\nreq = urllib.request.Request(\n    "${apiBaseUrl}?action=list&after_seq=100",\n    headers={"Authorization": "Bearer cfk_live_<YOUR_CLI_KEY>"},\n)\ndata = json.loads(urllib.request.urlopen(req).read().decode())`,
    },
    {
      id: 'ref-local-cli',
      num: '3',
      title: 'Develop locally — Supabase Edge Function CLI',
      description:
        'Download, deploy with --no-verify-jwt (matching verify_jwt = false in supabase/config.toml), or remove functions locally.',
      code: `supabase functions download corpus-api\nsupabase functions deploy corpus-api --no-verify-jwt\nsupabase functions deploy corpus-upload --no-verify-jwt\nsupabase functions delete corpus-api`,
    },
    {
      id: 'ref-upload-gate',
      num: '4',
      title: 'Static Screening Upload Gate (Same URL for GET & POST)',
      description:
        'GET checks TRAIN inventory, gaps, target population, and reconciliation status before generation; POST streams the ZIP (max 500 KB) to private staging, runs static repairs/diversity screening, and returns receipt + updated coverage.',
      code: `# 1) GET coverage & target gaps before generation\ncurl -s -H "Authorization: Bearer $CLI_KEY" "${uploadBaseUrl}"\n\n# 2) POST ZIP archive for static screening & publication\ncurl -s -X POST \\\n  -H "Authorization: Bearer $CLI_KEY" \\\n  -H "Content-Type: application/zip" \\\n  -H "X-Original-Filename: corpus_new.zip" \\\n  --data-binary @corpus_new.zip \\\n  "${uploadBaseUrl}"`,
    },
    {
      id: 'ref-audit-compare',
      num: '5',
      title: 'CLI Quality Check, Training Queue, Testing & Completion Commands',
      description:
        'Use --quality-queue to pull & fix archives in Quality Check, --mark-quality-passed / --move-to-active to return verified batches to Active, --training-queue at training time, or --all-batches when testing.',
      code: `# 1) Pull & extract Quality Check queue for a contributor\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --quality-queue --contributor "Mushfiqur" --out-dir ./qc_zips --extract\n\n# 2) Send cleaned Quality Check batches directly to Training (or optionally Move to Active)\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --send-to-training --from-state ./qc_zips/.craftly-quality-check.json\n\n# 3) Training time: pull & extract only the active Training Queue\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --training-queue --out-dir ./training_zips --extract\n\n# 4) Mark trained queue batches completed once training finishes\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --complete --from-state ./training_zips/.craftly-training-queue.json\n\n# 5) Testing / inspection: pull across all non-trashed batches\nCRAFTLY_CORPUS_URL="${apiBaseUrl}" CRAFTLY_CLI_KEY="$CLI_KEY" \\\nnode scripts/craftly-corpus.mjs --all-batches --out-dir ./test_zips`,
    },
  ];

  const guideSteps = [
    {
      id: 'step-1',
      num: '1',
      title: 'Step 1: Set Your corpus-api Endpoint & CLI Key (One-Time Setup)',
      description:
        'Generate a key above, then export your deployed corpus-api URL and key in your terminal or agent environment.',
      code: `export CORPUS_URL="${apiBaseUrl}"\nexport CLI_KEY="<YOUR_CLI_KEY>"`,
    },
    {
      id: 'step-2',
      num: '2',
      title: 'Step 2: Check Corpus Stats & Integrity Counts',
      description:
        'See total_count, indexed_seq_count, missing_seq_count, missing_sha256_count, and highest_corpus_seq.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=stats"`,
    },
    {
      id: 'step-3',
      num: '3',
      title: 'Step 3: Download the Latest Corpus',
      description:
        'Fetch and save the highest published serial directly as corpus_000001.zip, corpus_000002.zip, etc.',
      code: `META=$(curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=latest")\nURL=$(echo "$META" | jq -r '.download_url')\nOUT=$(echo "$META" | jq -r '.filename // ("corpus_" + ((.corpus_seq | tostring) | if length < 6 then ("000000" + .)[-6:] else . end) + ".zip")')\ncurl -L "$URL" -o "$OUT"`,
    },
    {
      id: 'step-4',
      num: '4',
      title: 'Step 4: Sync All Corpora (offset + has_more + SHA-256 Verified)',
      description:
        'Paginates corpus-api .corpora[] using offset & has_more (never stops at 50), verifies batch_id + SHA-256 on disk, and advances offset only after the whole page saves.',
      code: `touch synced_batches.txt offset.state\nOFFSET=$(cat offset.state); OFFSET=\${OFFSET:-0}\nwhile : ; do\n  RESP=$(curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=list&limit=100&offset=$OFFSET")\n  PAGE_OK=1; PAGE_COUNT=0\n  for row in $(echo "$RESP" | jq -r '.corpora[] | [.batch_id, (.corpus_seq | tostring), (.sha256 // ""), (.file_size_bytes | tostring)] | @tsv' | tr '\\t' ','); do\n    PAGE_COUNT=$((PAGE_COUNT + 1))\n    IFS=',' read -r ID SEQ EXPECTED_SHA BYTES <<< "$row"\n    OUT=$(printf "corpus_%06d.zip" "$SEQ")\n    if grep -q "^\${ID}:" synced_batches.txt && [ -f "$OUT" ]; then\n      RECORDED_SHA=$(grep "^\${ID}:" synced_batches.txt | tail -n1 | cut -d: -f2)\n      DISK_SHA=$(sha256sum "$OUT" | awk '{print $1}')\n      if [ "$DISK_SHA" = "$RECORDED_SHA" ] && { [ -z "$EXPECTED_SHA" ] || [ "$DISK_SHA" = "$EXPECTED_SHA" ]; }; then\n        continue\n      fi\n    fi\n    META=$(curl -s -H "Authorization: Bearer $CLI_KEY" "$CORPUS_URL?action=get&batch_id=$ID")\n    DL=$(echo "$META" | jq -r '.download_url')\n    META_SHA=$(echo "$META" | jq -r '.sha256 // empty')\n    curl -sL "$DL" -o "\${OUT}.part" && ACTUAL=$(wc -c < "\${OUT}.part" | tr -d ' ') && DISK_SHA=$(sha256sum "\${OUT}.part" | awk '{print $1}')\n    if [ "$ACTUAL" = "$BYTES" ] && { [ -z "$META_SHA" ] || [ "$DISK_SHA" = "$META_SHA" ]; } && unzip -tq "\${OUT}.part" >/dev/null 2>&1; then\n      mv "\${OUT}.part" "$OUT"\n      echo "\${ID}:\${DISK_SHA}" >> synced_batches.txt\n    else\n      rm -f "\${OUT}.part"; PAGE_OK=0; break\n    fi\n  done\n  [ "$PAGE_OK" -ne 1 ] && break\n  HAS_MORE=$(echo "$RESP" | jq -r '.has_more // false')\n  OFFSET=$((OFFSET + PAGE_COUNT))\n  echo "$OFFSET" > offset.state\n  [ "$HAS_MORE" != "true" ] && break\ndone`,
    },
  ];

  const modalSnippet = buildTrainingGuideSnippets({ apiBaseUrl }).notebookPython;
  const trainingWalkthroughSnippets = buildTrainingGuideSnippets({ apiBaseUrl });

  const fetchKeys = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoadingKeys(true);
    setErrorMessage(null);
    let edgeFetchError: unknown = null;
    try {
      if (supabaseUrl) {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (accessToken) {
          try {
            const res = await fetchWithNetworkRetry(
              `${uploadBaseUrl}?action=cli_keys`,
              {
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                },
              },
              { retries: 2 }
            );
            if (res.ok) {
              const payload = (await res.json()) as { keys?: CliApiKey[] };
              setKeys(Array.isArray(payload.keys) ? payload.keys : []);
              return;
            }
          } catch (edgeErr) {
            edgeFetchError = edgeErr;
            console.warn('Edge Function CLI key fetch failed, trying direct DB fallback:', edgeErr);
          }
        }
      }

      const { data, error } = await supabase
        .from('cli_api_keys')
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('CLI keys fetch error:', error);
        setErrorMessage(formatNetworkAwareError(edgeFetchError ?? error, 'Failed to load CLI keys.'));
        return;
      }

      const rows = ((data || []) as CliApiKey[]).map((k) => ({
        ...k,
        is_owner: k.created_by === user.id,
        can_copy: false,
      }));
      setKeys(rows);
    } catch (err) {
      console.error('Error fetching CLI keys:', err);
      setErrorMessage(formatNetworkAwareError(edgeFetchError ?? err, 'Failed to load CLI keys.'));
    } finally {
      setLoadingKeys(false);
    }
  }, [user, isAdmin, uploadBaseUrl]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  // Automatically recover when browser network comes back online after a transient drop
  useEffect(() => {
    if (typeof window === 'undefined' || !errorMessage) return;
    const handleOnline = () => {
      void fetchKeys();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [errorMessage, fetchKeys]);

  if (!isAdmin || !user) {
    return null;
  }

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setGeneratedToken(null);
    setIsGenerating(true);

    try {
      const name = keyLabel.trim() || 'CLI Agent Key';
      // Non-idempotent POST: do not blindly retry creation to avoid duplicate keys on dropped responses
      const payload = await postCliKeysAction<{ token?: string }>(
        uploadBaseUrl,
        'cli_keys_create',
        { name },
        { retries: 0, fallbackError: 'Failed to generate CLI key' }
      );
      if (!payload.token) {
        throw new Error('Failed to generate CLI key.');
      }

      setGeneratedToken(payload.token);
      setKeyLabel('');
      await fetchKeys();
    } catch (err) {
      console.error('Error generating CLI key:', err);
      setErrorMessage(formatNetworkAwareError(err, 'Failed to generate CLI key.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyOwnedKey = async (keyItem: CliApiKey) => {
    if (!user || keyItem.created_by !== user.id || !keyItem.can_copy) {
      return;
    }
    setCopyingKeyId(keyItem.id);
    setErrorMessage(null);
    try {
      const payload = await postCliKeysAction<{ token?: string }>(
        uploadBaseUrl,
        'cli_keys_copy',
        { keyId: keyItem.id },
        { retries: 2, fallbackError: 'Failed to retrieve key' }
      );
      if (!payload.token) {
        throw new Error('Failed to retrieve key.');
      }

      await navigator.clipboard.writeText(payload.token);
      setCopiedKeyId(keyItem.id);
      setTimeout(() => {
        setCopiedKeyId((curr) => (curr === keyItem.id ? null : curr));
      }, 2000);
    } catch (err) {
      console.error('Error copying CLI key:', err);
      setErrorMessage(formatNetworkAwareError(err, 'Failed to copy CLI key.'));
    } finally {
      setCopyingKeyId(null);
    }
  };

  const handleRevokeKey = async (keyItem: CliApiKey) => {
    if (!user || keyItem.created_by !== user.id) return;
    setActionId(keyItem.id);
    setErrorMessage(null);
    try {
      await postCliKeysAction<Record<string, unknown>>(
        uploadBaseUrl,
        'cli_keys_revoke',
        { keyId: keyItem.id },
        { retries: 2, fallbackError: 'Failed to revoke CLI key' }
      );

      setKeys((prev) =>
        prev.map((k) => (k.id === keyItem.id ? { ...k, is_active: false } : k))
      );
    } catch (err) {
      console.error('Error revoking CLI key:', err);
      setErrorMessage(formatNetworkAwareError(err, 'Failed to revoke CLI key.'));
    } finally {
      setActionId(null);
    }
  };

  const handleDeleteKey = async (keyItem: CliApiKey) => {
    if (!user || keyItem.created_by !== user.id) return;
    setActionId(keyItem.id);
    setErrorMessage(null);
    try {
      await postCliKeysAction<Record<string, unknown>>(
        uploadBaseUrl,
        'cli_keys_delete',
        { keyId: keyItem.id },
        { retries: 2, fallbackError: 'Failed to delete CLI key' }
      );

      setKeys((prev) => prev.filter((k) => k.id !== keyItem.id));
    } catch (err) {
      console.error('Error deleting CLI key:', err);
      setErrorMessage(formatNetworkAwareError(err, 'Failed to delete CLI key.'));
    } finally {
      setActionId(null);
    }
  };

  const handleCopyToken = () => {
    if (!generatedToken) return;
    navigator.clipboard.writeText(generatedToken);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const handleCopySnippet = (target: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTarget(target);
    setTimeout(() => setCopiedTarget(null), 2000);
  };

  const activeCount = keys.filter((k) => k.is_active).length;

  const handleRunSerialDryRun = async () => {
    if (!isAdmin || serialDryRunRunning || serialBackfillRunning) return;
    setSerialDryRunRunning(true);
    setErrorMessage(null);
    try {
      const res = await postCliKeysAction<{
        total_published?: number;
        total_non_canonical_before?: number;
        remaining_non_canonical?: number;
        done?: boolean;
        results?: { corpus_seq: number | null; previous_storage_path?: string; storage_path?: string }[];
      }>(
        uploadBaseUrl,
        'backfill_serial_storage',
        { dry_run: true, limit: 10 },
        { retries: 1, timeoutMs: 30000, fallbackError: 'Failed to inspect serial storage status' }
      );
      const totalPub = Number(res.total_published || 0);
      const nonCanon = Number(res.total_non_canonical_before || 0);
      setSerialBackfillStatus({
        totalPublished: totalPub,
        remaining: nonCanon,
        renamedTotal: 0,
        failedTotal: 0,
        done: Boolean(res.done),
        samples: Array.isArray(res.results) ? res.results.slice(0, 5) : [],
        message:
          nonCanon === 0
            ? `All ${totalPub.toLocaleString()} published archives already use canonical corpus_XXXXXX.zip storage filenames.`
            : `${nonCanon.toLocaleString()} of ${totalPub.toLocaleString()} published archives are queued for serial storage alignment.`,
      });
    } catch (err) {
      setErrorMessage(formatNetworkAwareError(err, 'Failed to run serial storage dry-run check.'));
    } finally {
      setSerialDryRunRunning(false);
    }
  };

  const handleRunSerialBackfillAll = async () => {
    if (!isAdmin || serialBackfillRunning || serialDryRunRunning) return;
    serialBackfillAbortRef.current = false;
    setSerialBackfillRunning(true);
    setErrorMessage(null);

    let cumulativeRenamed = 0;
    let cumulativeFailed = 0;

    try {
      while (!serialBackfillAbortRef.current) {
        const res = await postCliKeysAction<{
          total_published?: number;
          renamed?: number;
          failed?: number;
          remaining_non_canonical?: number;
          done?: boolean;
        }>(
          uploadBaseUrl,
          'backfill_serial_storage',
          { dry_run: false, limit: 100 },
          { retries: 1, timeoutMs: 60000, fallbackError: 'Serial storage backfill batch failed' }
        );

        const batchRenamed = Number(res.renamed || 0);
        const batchFailed = Number(res.failed || 0);
        const totalPub = Number(res.total_published || 0);
        const remaining = Number(res.remaining_non_canonical || 0);
        const done = Boolean(res.done);

        cumulativeRenamed += batchRenamed;
        cumulativeFailed += batchFailed;

        setSerialBackfillStatus({
          totalPublished: totalPub,
          remaining,
          renamedTotal: cumulativeRenamed,
          failedTotal: cumulativeFailed,
          done,
          message: done
            ? `Completed! Renamed ${cumulativeRenamed.toLocaleString()} storage objects into canonical corpus_XXXXXX.zip filenames.`
            : `Renamed ${cumulativeRenamed.toLocaleString()} objects (${remaining.toLocaleString()} remaining)...`,
        });

        if (done || batchFailed > 0 || batchRenamed === 0) {
          break;
        }
      }

      if (serialBackfillAbortRef.current) {
        setSerialBackfillStatus((prev) =>
          prev
            ? {
                ...prev,
                message: `Paused after renaming ${cumulativeRenamed.toLocaleString()} objects (${prev.remaining.toLocaleString()} remaining). You can resume anytime.`,
              }
            : null
        );
      }
    } catch (err) {
      setErrorMessage(formatNetworkAwareError(err, 'Serial storage alignment interrupted.'));
    } finally {
      setSerialBackfillRunning(false);
    }
  };

  const renderGuideSteps = (
    items: { id: string; num: string; title: string; description: string; code: string }[]
  ) => (
    <div className="space-y-3">
      {items.map((step) => (
        <div
          key={step.id}
          className="p-4 rounded-lg bg-white border border-zinc-200 space-y-2.5 min-w-0"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start space-x-2.5 min-w-0">
              <span className="w-5 h-5 rounded bg-black text-white text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5">
                {step.num}
              </span>
              <div className="min-w-0">
                <h4 className="text-xs font-bold text-black">{step.title}</h4>
                <p className="text-xs text-zinc-600 mt-0.5">{step.description}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleCopySnippet(step.id, step.code)}
              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedTarget === step.id ? (
                <>
                  <Check className="w-3 h-3 text-black" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-black" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
            {step.code}
          </pre>
        </div>
      ))}
    </div>
  );

  const renderCollapsibleSection = ({
    title,
    icon,
    isOpen,
    onToggle,
    children,
  }: {
    title: string;
    icon?: React.ReactNode;
    isOpen: boolean;
    onToggle: () => void;
    children: React.ReactNode;
  }) => (
    <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full px-4 py-3 flex items-center justify-between text-left bg-[#FAFAFA] hover:bg-zinc-100/70 transition-colors"
      >
        <div className="flex items-center space-x-2">
          {isOpen ? (
            <ChevronDown className="w-4 h-4 text-black shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-black shrink-0" />
          )}
          {icon}
          <span className="text-xs font-bold text-black">{title}</span>
        </div>
        <span className="text-[10px] font-mono text-zinc-500 uppercase">
          {isOpen ? 'Hide' : 'Show'}
        </span>
      </button>

      {isOpen && (
        <div className="p-4 border-t border-zinc-200 space-y-4">
          {children}
        </div>
      )}
    </div>
  );

  return (
    <div className="w-full bg-white border border-zinc-200 rounded-xl p-6 sm:p-7 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pb-4 border-b border-zinc-200/80">
        <h2 className="text-lg font-bold tracking-tight text-black flex flex-wrap items-center gap-2.5">
          <Terminal className="w-4 h-4 text-black shrink-0" />
          <span>CLI &amp; Agent Access</span>
          <span className="inline-flex items-center px-2 py-1 rounded-md text-[10px] leading-none font-mono font-semibold tracking-wider bg-zinc-900 text-white border border-zinc-900 uppercase shrink-0 whitespace-nowrap">
            ADMIN ONLY
          </span>
        </h2>

        <button
          type="button"
          onClick={fetchKeys}
          disabled={loadingKeys}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 hover:border-zinc-500 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-800 hover:text-black transition-colors self-start sm:self-auto shrink-0 whitespace-nowrap disabled:opacity-50"
          title="Refresh CLI keys"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingKeys ? 'animate-spin text-black' : ''}`} />
          <span>Refresh Keys</span>
        </button>
      </div>

      {/* Error Alert */}
      {errorMessage && (
        <div className="mb-5 p-3 rounded-lg bg-zinc-100 border border-zinc-300 text-black text-xs flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 text-black" />
            <span>{errorMessage}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchKeys()}
              disabled={loadingKeys}
              className="px-2.5 py-1 rounded-md border border-zinc-300 hover:border-black bg-white text-[11px] font-semibold text-black transition-colors disabled:opacity-50"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-zinc-500 hover:text-black"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Newly Generated Raw Key Callout (Displayed Once) */}
      {generatedToken && (
        <div className="mb-6 p-4 rounded-xl bg-[#FAFAFA] border-2 border-black text-black">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div className="flex items-center space-x-2">
              <Key className="w-4 h-4 text-black shrink-0" />
              <span className="text-xs font-bold uppercase tracking-wider">
                New CLI Key Generated — Copy Now
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGeneratedToken(null)}
              className="text-zinc-500 hover:text-black"
              aria-label="Dismiss generated key"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-zinc-600 mb-3">
            Stored with SHA-256 verification and owner-only encrypted backup so only you ({user.email || 'the creating admin'}) can re-copy this key later from the list below.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 bg-white border border-zinc-300 rounded-lg px-3 py-2 text-xs font-mono text-black select-all break-all">
              {generatedToken}
            </code>
            <button
              type="button"
              onClick={handleCopyToken}
              className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors shrink-0 whitespace-nowrap"
            >
              {copiedToken ? (
                <>
                  <Check className="w-3.5 h-3.5 text-white" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-white" />
                  <span>Copy Key</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Generate Key Form */}
      <form onSubmit={handleGenerateKey} className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 mb-6">
        <div className="flex-1">
          <label className="block text-xs font-medium text-zinc-800 mb-1.5">
            Key Label
          </label>
          <input
            type="text"
            value={keyLabel}
            onChange={(e) => setKeyLabel(e.target.value)}
            placeholder="e.g. Claude Code Training Agent"
            className="w-full bg-[#FAFAFA] border border-zinc-300 focus:border-black focus:ring-1 focus:ring-black rounded-lg px-3 py-2 text-xs text-black placeholder-zinc-400 transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={isGenerating}
          className="inline-flex items-center justify-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 shadow-sm transition-all disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              <span>Generating...</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5 text-white" />
              <span>Generate CLI Key</span>
            </>
          )}
        </button>
      </form>

      {/* Keys Table */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700 font-mono">
            CLI API Keys ({activeCount} active / {keys.length} total)
          </h3>
        </div>

        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-200 bg-[#FAFAFA] text-[10px] font-mono uppercase tracking-wider text-zinc-600">
                <th className="py-2.5 px-4">Label</th>
                <th className="py-2.5 px-4">Owner</th>
                <th className="py-2.5 px-4">Key Prefix</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Created</th>
                <th className="py-2.5 px-4">Last Used</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 text-xs">
              {loadingKeys && keys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500 font-mono">
                    <div className="inline-flex items-center space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin text-black" />
                      <span>Loading CLI keys...</span>
                    </div>
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500">
                    No CLI keys yet. Generate one above to authorize an agent or terminal.
                  </td>
                </tr>
              ) : (
                keys.map((k) => {
                  const isOwner = k.is_owner ?? k.created_by === user.id;
                  const canCopy = Boolean(isOwner && k.can_copy);
                  const ownerLabel = isOwner
                    ? 'You'
                    : k.owner_name || k.owner_email || `Admin ${k.created_by.slice(0, 8)}`;

                  return (
                  <tr key={k.id} className="hover:bg-zinc-50 transition-colors">
                    <td className="py-3 px-4 font-semibold text-black">
                      {k.name}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isOwner ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-zinc-100 text-black border border-zinc-300">
                          You
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center space-x-1 text-[11px] font-mono text-zinc-600"
                          title={k.owner_email || k.created_by}
                        >
                          <Lock className="w-3 h-3 text-zinc-400 shrink-0" />
                          <span className="truncate max-w-[140px]">{ownerLabel}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-700 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-zinc-100 border border-zinc-200 text-black text-[11px]">
                        {k.key_prefix}...
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {k.is_active ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-black text-white">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-zinc-100 text-zinc-500 border border-zinc-300 line-through">
                          Revoked
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-600 text-[11px] whitespace-nowrap">
                      {new Date(k.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-500 text-[11px] whitespace-nowrap">
                      {k.last_used_at
                        ? new Date(k.last_used_at).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Never used'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isOwner ? (
                          <>
                            {canCopy ? (
                              <button
                                type="button"
                                onClick={() => handleCopyOwnedKey(k)}
                                disabled={copyingKeyId === k.id || actionId === k.id}
                                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap"
                                title="Copy your CLI API key to clipboard"
                              >
                                {copyingKeyId === k.id ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin text-white" />
                                    <span>Copying...</span>
                                  </>
                                ) : copiedKeyId === k.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-white" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3 text-white" />
                                    <span>Copy Key</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span
                                className="inline-flex items-center space-x-1 px-2 py-1 rounded-md text-[10px] font-mono bg-zinc-100 text-zinc-500 border border-zinc-200 whitespace-nowrap"
                                title="Legacy hash-only key created before re-copy support; generate a new key above to enable re-copy anytime."
                              >
                                <Lock className="w-2.5 h-2.5 text-zinc-400" />
                                <span>Legacy key (hash-only)</span>
                              </span>
                            )}
                            {k.is_active && (
                              <button
                                type="button"
                                onClick={() => handleRevokeKey(k)}
                                disabled={actionId === k.id}
                                className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
                              >
                                {actionId === k.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-black" />
                                ) : (
                                  <Ban className="w-3 h-3 text-black" />
                                )}
                                <span>Revoke</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteKey(k)}
                              disabled={actionId === k.id}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-zinc-700 hover:text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
                              title="Delete key permanently"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </>
                        ) : (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[10px] font-mono bg-zinc-100 text-zinc-500 border border-zinc-200 whitespace-nowrap"
                            title="Only the admin who created this key can copy, revoke, or delete it."
                          >
                            <Lock className="w-2.5 h-2.5 text-zinc-400" />
                            <span>Created by another admin</span>
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collapsible Guides (Admin Only, hidden by default) */}
      <div className="pt-6 border-t border-zinc-200 space-y-3">
        {renderCollapsibleSection({
          title: 'Quick Start Guide (Admin Only)',
          icon: <BookOpen className="w-3.5 h-3.5 text-black shrink-0" />,
          isOpen: showQuickStartGuide,
          onToggle: () => setShowQuickStartGuide((prev) => !prev),
          children: (
            <>
              <p className="text-xs text-zinc-600">
                Simple step-by-step commands to check corpus count, download archives, and train in Modal.
              </p>
              {renderGuideSteps(guideSteps)}
            </>
          ),
        })}

        {renderCollapsibleSection({
          title: 'Training Queue Notebook & GPU Runtime Pull (Python & CLI)',
          isOpen: showModalGuide,
          onToggle: () => setShowModalGuide((prev) => !prev),
          children: (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-zinc-600">
                    Paste directly into a Colab, Modal, or Jupyter notebook cell with <code className="font-mono text-black">CORPUS_URL</code> and <code className="font-mono text-black">CLI_KEY</code> set. Pulls ONLY <code className="font-mono text-black">?action=training_queue</code>.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleCopySnippet('modal', modalSnippet)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-black text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedTarget === 'modal' ? (
                      <>
                        <Check className="w-3 h-3 text-white" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-white" />
                        <span>Copy Python</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                  {modalSnippet}
                </pre>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-black">
                    CLI Pull (--training-queue) &amp; Mark Completed (--complete)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopySnippet('training-cli-card', trainingWalkthroughSnippets.cliWorkflow)
                    }
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedTarget === 'training-cli-card' ? (
                      <>
                        <Check className="w-3 h-3 text-black" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-black" />
                        <span>Copy CLI</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 rounded-md bg-[#FAFAFA] border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                  {trainingWalkthroughSnippets.cliWorkflow}
                </pre>
              </div>
            </div>
          ),
        })}

        {renderCollapsibleSection({
          title: 'REST API Guide (Admin Only)',
          icon: <Globe className="w-3.5 h-3.5 text-black shrink-0" />,
          isOpen: showRestApiGuide,
          onToggle: () => setShowRestApiGuide((prev) => !prev),
          children: (
            <>
              <p className="text-xs text-zinc-600">
                Call corpus-api with your Bearer key to check stats, filter batches after a sequence number, and get signed download URLs.
              </p>
              {renderGuideSteps(restApiSteps)}
            </>
          ),
        })}

        {renderCollapsibleSection({
          title: 'Function Invoke & Local CLI Reference (Admin Only)',
          icon: <Terminal className="w-3.5 h-3.5 text-black shrink-0" />,
          isOpen: showReferenceGuide,
          onToggle: () => setShowReferenceGuide((prev) => !prev),
          children: (
            <>
              <p className="text-xs text-zinc-600">
                Invoke <code className="font-mono text-black">corpus-api</code> or <code className="font-mono text-black">corpus-cli</code> using <code className="font-mono text-black">Authorization: Bearer &lt;YOUR_CLI_KEY&gt;</code> (optional <code className="font-mono text-black">apikey</code> header supported; <code className="font-mono text-black">verify_jwt = false</code> in <code className="font-mono text-black">supabase/config.toml</code>).
              </p>
              {renderGuideSteps(referenceSteps)}
            </>
          ),
        })}

        {renderCollapsibleSection({
          title: 'Storage Serial Alignment & Historical Backfill (Admin Only)',
          icon: <FolderSync className="w-3.5 h-3.5 text-black shrink-0" />,
          isOpen: showSerialAlignTool,
          onToggle: () => setShowSerialAlignTool((prev) => !prev),
          children: (
            <div className="space-y-3">
              <p className="text-xs text-zinc-600">
                Rename legacy objects in <code className="font-mono text-black">corpus-archives</code> to their immutable canonical serial filenames (<code className="font-mono text-black">&lt;user_id&gt;/corpus_XXXXXX.zip</code>) in safe batches of 100 while preserving <code className="font-mono text-black">corpus_seq</code> and original upload filenames.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRunSerialDryRun}
                  disabled={serialDryRunRunning || serialBackfillRunning}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50"
                >
                  {serialDryRunRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Checking...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Check Pending (Dry Run)</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleRunSerialBackfillAll}
                  disabled={serialBackfillRunning || serialDryRunRunning}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  {serialBackfillRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                      <span>Aligning Existing Archives...</span>
                    </>
                  ) : (
                    <>
                      <FolderSync className="w-3.5 h-3.5 text-white" />
                      <span>Align All Existing Archives</span>
                    </>
                  )}
                </button>

                {serialBackfillRunning && (
                  <button
                    type="button"
                    onClick={() => {
                      serialBackfillAbortRef.current = true;
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-black border border-zinc-300 hover:bg-zinc-100"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </button>
                )}
              </div>

              {serialBackfillStatus && (
                <div className="p-3 rounded-lg bg-white border border-zinc-200 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-black">{serialBackfillStatus.message}</span>
                    <span className="font-mono text-[11px] text-zinc-600">
                      Remaining: {serialBackfillStatus.remaining.toLocaleString()}
                    </span>
                  </div>
                  {serialBackfillStatus.samples && serialBackfillStatus.samples.length > 0 && (
                    <div className="pt-2 border-t border-zinc-100 space-y-1 font-mono text-[11px] text-zinc-600">
                      {serialBackfillStatus.samples.map((s, idx) => (
                        <div key={`${s.corpus_seq}-${idx}`} className="truncate">
                          #{s.corpus_seq}: {s.previous_storage_path} &rarr; {s.storage_path}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ),
        })}
      </div>
    </div>
  );
};
