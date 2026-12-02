import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, supabaseUrl } from '../lib/supabase';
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
} from 'lucide-react';

async function sha256Hex(rawKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(rawKey);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Generate 'cfk_live_' + 48 hex characters (24 random bytes)
function generateRawCliKey(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `cfk_live_${hex}`;
}

function formatSupabaseError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    return err.message || fallback;
  }
  if (err && typeof err === 'object') {
    const e = err as { message?: string; code?: string; details?: string; hint?: string };
    const parts = [
      e.code ? `[${e.code}]` : null,
      e.message || fallback,
      e.details ? `Details: ${e.details}` : null,
      e.hint ? `Hint: ${e.hint}` : null,
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(' — ');
  }
  return fallback;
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
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [showModalGuide, setShowModalGuide] = useState(false);
  const [showRestApiGuide, setShowRestApiGuide] = useState(false);
  const [showReferenceGuide, setShowReferenceGuide] = useState(false);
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
      title: 'API 3 — List Only New Corpora After #100 (after_seq=100)',
      description: 'Fetch corpora strictly after a known corpus_seq in ascending order.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=list&after_seq=100"`,
    },
    {
      id: 'api-4',
      num: '4',
      title: 'API 4 — Fetch Latest Corpus & Signed Download URL',
      description: 'Retrieve metadata and a fresh signed download_url for the newest corpus.',
      code: `curl -s -H "Authorization: Bearer $CLI_KEY" "$API_URL?action=latest"`,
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
        'GET checks TRAIN inventory, gaps, target population, and reconciliation status before generation; POST streams the ZIP (max 200 KB) to private staging, runs static repairs/diversity screening, and returns receipt + updated coverage.',
      code: `# 1) GET coverage & target gaps before generation\ncurl -s -H "Authorization: Bearer $CLI_KEY" "${uploadBaseUrl}"\n\n# 2) POST ZIP archive for static screening & publication\ncurl -s -X POST \\\n  -H "Authorization: Bearer $CLI_KEY" \\\n  -H "Content-Type: application/zip" \\\n  -H "X-Original-Filename: corpus_new.zip" \\\n  --data-binary @corpus_new.zip \\\n  "${uploadBaseUrl}"`,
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

  const modalSnippet = `import os, json, hashlib, pathlib, zipfile, urllib.request

CORPUS_URL = os.environ.get("CORPUS_URL", os.environ.get("API_URL", "")).rstrip("/")
CLI_KEY = os.environ["CLI_KEY"]
STATE_FILE = pathlib.Path("/tmp/craftly_state.json")
OUT_DIR = pathlib.Path("/tmp/corpus_data")
OUT_DIR.mkdir(parents=True, exist_ok=True)
state = json.loads(STATE_FILE.read_text()) if STATE_FILE.exists() else {"offset": 0, "batches": {}}

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()

offset = int(state.get("offset") or 0)
while True:
    qs = f"action=list&limit=100&offset={offset}"
    req = urllib.request.Request(f"{CORPUS_URL}?{qs}", headers={"Authorization": f"Bearer {CLI_KEY}"})
    page = json.loads(urllib.request.urlopen(req, timeout=30).read().decode())
    items = page.get("corpora") if "corpora" in page else page.get("archives", [])
    for item in items:
        bid, seq = item["batch_id"], item.get("corpus_seq")
        fname = f"corpus_{seq:06d}.zip" if isinstance(seq, int) and seq > 0 else f"corpus_{bid}.zip"
        zip_path = OUT_DIR / fname
        rec = state["batches"].get(bid)
        if rec and zip_path.exists() and sha256_file(zip_path) == rec["sha256"] and (not item.get("sha256") or rec["sha256"] == item["sha256"]):
            continue
        dl_req = urllib.request.Request(f"{CORPUS_URL}?action=get&batch_id={bid}", headers={"Authorization": f"Bearer {CLI_KEY}"})
        meta = json.loads(urllib.request.urlopen(dl_req, timeout=30).read().decode())
        part_path = zip_path.with_suffix(".zip.part")
        urllib.request.urlretrieve(meta["download_url"], part_path)
        actual_sha = sha256_file(part_path)
        if os.path.getsize(part_path) != item["file_size_bytes"] or (meta.get("sha256") and actual_sha != meta["sha256"]):
            part_path.unlink(missing_ok=True)
            raise RuntimeError(f"Integrity mismatch for {bid}")
        with zipfile.ZipFile(part_path, "r") as zf:
            if zf.testzip() is not None:
                raise RuntimeError(f"Corrupt ZIP for {bid}")
            zf.extractall(OUT_DIR / zip_path.stem)
        os.replace(part_path, zip_path)
        state["batches"][bid] = {"corpus_seq": seq, "sha256": actual_sha, "filename": zip_path.name}
        STATE_FILE.write_text(json.dumps(state))
    offset += len(items)
    state["offset"] = offset
    STATE_FILE.write_text(json.dumps(state))
    if not page.get("has_more"):
        break

print("Synced verified batches:", len(state["batches"]))`;

  const fetchKeys = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoadingKeys(true);
    setErrorMessage(null);
    try {
      const { data, error } = await supabase
        .from('cli_api_keys')
        .select('id, name, key_prefix, created_by, is_active, last_used_at, expires_at, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('CLI keys fetch error:', error);
        setErrorMessage(formatSupabaseError(error, 'Failed to load CLI keys.'));
        return;
      }

      setKeys((data || []) as CliApiKey[]);
    } catch (err) {
      console.error('Error fetching CLI keys:', err);
      setErrorMessage(formatSupabaseError(err, 'Failed to load CLI keys.'));
    } finally {
      setLoadingKeys(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  if (!isAdmin || !user) {
    return null;
  }

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setGeneratedToken(null);
    setIsGenerating(true);

    try {
      const rawToken = generateRawCliKey();
      const keyPrefix = rawToken.slice(0, 16);
      const keyHash = await sha256Hex(rawToken);
      const name = keyLabel.trim() || 'CLI Agent Key';

      const { error } = await supabase.from('cli_api_keys').insert([
        {
          name,
          key_prefix: keyPrefix,
          key_hash: keyHash,
          created_by: user.id,
          is_active: true,
        },
      ]);

      if (error) {
        console.error('CLI key insert error:', error);
        setErrorMessage(formatSupabaseError(error, 'Failed to generate CLI key.'));
        return;
      }

      setGeneratedToken(rawToken);
      setKeyLabel('');
      await fetchKeys();
    } catch (err) {
      console.error('Error generating CLI key:', err);
      setErrorMessage(formatSupabaseError(err, 'Failed to generate CLI key.'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    setActionId(id);
    setErrorMessage(null);
    try {
      const { error } = await supabase
        .from('cli_api_keys')
        .update({ is_active: false })
        .eq('id', id);

      if (error) {
        console.error('CLI key revoke error:', error);
        setErrorMessage(formatSupabaseError(error, 'Failed to revoke CLI key.'));
        return;
      }

      setKeys((prev) =>
        prev.map((k) => (k.id === id ? { ...k, is_active: false } : k))
      );
    } catch (err) {
      console.error('Error revoking CLI key:', err);
      setErrorMessage(formatSupabaseError(err, 'Failed to revoke CLI key.'));
    } finally {
      setActionId(null);
    }
  };

  const handleDeleteKey = async (id: string) => {
    setActionId(id);
    setErrorMessage(null);
    try {
      const { error } = await supabase
        .from('cli_api_keys')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('CLI key delete error:', error);
        setErrorMessage(formatSupabaseError(error, 'Failed to delete CLI key.'));
        return;
      }

      setKeys((prev) => prev.filter((k) => k.id !== id));
    } catch (err) {
      console.error('Error deleting CLI key:', err);
      setErrorMessage(formatSupabaseError(err, 'Failed to delete CLI key.'));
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-5 border-b border-zinc-200">
        <div>
          <h2 className="text-lg font-bold text-black flex flex-wrap items-center gap-2">
            <Terminal className="w-4 h-4 text-black shrink-0" />
            <span>CLI &amp; Agent Access</span>
            <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-black text-white uppercase shrink-0 whitespace-nowrap">
              ADMIN ONLY
            </span>
          </h2>
          <p className="text-xs text-zinc-600 mt-1">
            Generate SHA-256 hashed API keys (<code className="text-black font-mono bg-zinc-100 border border-zinc-200 px-1 py-0.5 rounded">cfk_live_...</code>) for automated agents and training scripts.
          </p>
        </div>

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
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-black" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-zinc-500 hover:text-black"
          >
            <X className="w-4 h-4" />
          </button>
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
            Only the SHA-256 hash is stored in the database. This raw token will not be displayed again.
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
                  <td colSpan={6} className="py-8 text-center text-zinc-500 font-mono">
                    <div className="inline-flex items-center space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin text-black" />
                      <span>Loading CLI keys...</span>
                    </div>
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-500">
                    No CLI keys yet. Generate one above to authorize an agent or terminal.
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className="hover:bg-zinc-50 transition-colors">
                    <td className="py-3 px-4 font-semibold text-black">
                      {k.name}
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
                        {k.is_active && (
                          <button
                            type="button"
                            onClick={() => handleRevokeKey(k.id)}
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
                          onClick={() => handleDeleteKey(k.id)}
                          disabled={actionId === k.id}
                          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-zinc-700 hover:text-black hover:bg-zinc-100 border border-zinc-300 transition-colors disabled:opacity-50 whitespace-nowrap"
                          title="Delete key permanently"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Start Guide (Admin Only) */}
      <div className="pt-6 border-t border-zinc-200 space-y-4">
        <div>
          <div className="flex items-center space-x-2">
            <BookOpen className="w-4 h-4 text-black shrink-0" />
            <h3 className="text-sm font-bold text-black tracking-tight">
              Quick Start Guide (Admin Only)
            </h3>
          </div>
          <p className="text-xs text-zinc-600 mt-1">
            Simple step-by-step commands to check corpus count, download archives, and train in Modal.
          </p>
        </div>

        {/* Steps 1 to 4 */}
        {renderGuideSteps(guideSteps)}

        {/* Optional Collapsible: Modal Notebook Direct Pull (Python) */}
        {renderCollapsibleSection({
          title: 'Modal Notebook Direct Pull (Python)',
          isOpen: showModalGuide,
          onToggle: () => setShowModalGuide((prev) => !prev),
          children: (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-zinc-600">
                  Paste directly into a Modal Notebook cell with <code className="font-mono text-black">CORPUS_URL</code> and <code className="font-mono text-black">CLI_KEY</code> secrets set.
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
          ),
        })}
      </div>

      {/* Collapsible Additional Guides (Admin Only, hidden by default) */}
      <div className="mt-4 space-y-3">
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
      </div>
    </div>
  );
};
