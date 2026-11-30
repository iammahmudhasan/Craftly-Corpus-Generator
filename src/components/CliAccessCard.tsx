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
  const [copiedTarget, setCopiedTarget] = useState<'script' | 'curl' | 'modal' | null>(null);
  const [guideTab, setGuideTab] = useState<'cli' | 'modal'>('cli');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const functionBaseUrl = `${(supabaseUrl || 'https://your-project-id.supabase.co').replace(/\/+$/, '')}/functions/v1/corpus-cli`;
  const scriptSnippet = `export CRAFTLY_CORPUS_URL="${functionBaseUrl}"\nexport CRAFTLY_CLI_KEY="<YOUR_CLI_KEY>"\nnode scripts/craftly-corpus.mjs`;
  const curlSnippet = `curl -s -H "Authorization: Bearer <YOUR_CLI_KEY>" "${functionBaseUrl}?action=latest"`;
  const modalSnippet = `import os
import zipfile
import modal

app = modal.App("craftly-corpus-training")
image = modal.Image.debian_slim().pip_install("requests")

@app.function(
    image=image,
    secrets=[modal.Secret.from_name("craftly-corpus-secrets")],
)
def train_from_latest_corpus():
    import requests

    api_url = os.environ.get(
        "CRAFTLY_CORPUS_URL",
        "${functionBaseUrl}?action=latest",
    )
    cli_key = os.environ["CRAFTLY_CLI_KEY"]

    # 1. Fetch short-lived signed download URL for latest corpus.zip
    resp = requests.get(
        api_url,
        headers={"Authorization": f"Bearer {cli_key}"},
        timeout=30,
    )
    resp.raise_for_status()
    meta = resp.json()

    # 2. Download & extract corpus.zip to /tmp/corpus_data (or /vol/corpus_data)
    zip_path = "/tmp/corpus.zip"
    extract_dir = "/tmp/corpus_data"
    os.makedirs(extract_dir, exist_ok=True)

    with requests.get(meta["download_url"], stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(zip_path, "wb") as f:
            for chunk in r.iter_content(chunk_size=8192):
                f.write(chunk)

    with zipfile.ZipFile(zip_path, "r") as zf:
        zf.extractall(extract_dir)

    print(f"Extracted #{meta.get('corpus_seq')} ({meta['original_filename']}) -> {extract_dir}")

    # 3. Run model training directly using files inside extract_dir
    # train_model(data_dir=extract_dir)`;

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

  const handleCopySnippet = (target: 'script' | 'curl' | 'modal', text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTarget(target);
    setTimeout(() => setCopiedTarget(null), 2000);
  };

  const activeCount = keys.filter((k) => k.is_active).length;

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

      {/* Admin-Only CLI & Modal Notebook Guide */}
      <div className="pt-5 border-t border-zinc-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center space-x-2">
            <BookOpen className="w-4 h-4 text-black shrink-0" />
            <h3 className="text-sm font-bold text-black tracking-tight">
              CLI &amp; Modal Notebook Guide
            </h3>
          </div>

          <div className="inline-flex items-center p-0.5 bg-zinc-100 rounded-lg border border-zinc-200 text-xs self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setGuideTab('cli')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                guideTab === 'cli'
                  ? 'bg-black text-white shadow-sm'
                  : 'text-zinc-600 hover:text-black'
              }`}
            >
              CLI &amp; Agent Access
            </button>
            <button
              type="button"
              onClick={() => setGuideTab('modal')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-all ${
                guideTab === 'modal'
                  ? 'bg-black text-white shadow-sm'
                  : 'text-zinc-600 hover:text-black'
              }`}
            >
              Modal Notebook Training
            </button>
          </div>
        </div>

        {guideTab === 'cli' ? (
          <div className="space-y-4">
            <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs text-zinc-700">
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">1. Generate Key</span>
                Create a labeled <code className="font-mono text-black">cfk_live_...</code> key above and copy it once.
              </li>
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">2. Export Env</span>
                Set <code className="font-mono text-black">CRAFTLY_CORPUS_URL</code> and <code className="font-mono text-black">CRAFTLY_CLI_KEY</code> in your shell or agent.
              </li>
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">3. Pull &amp; Unzip</span>
                Run <code className="font-mono text-black">node scripts/craftly-corpus.mjs</code> or <code className="font-mono text-black">curl</code> with <code className="font-mono text-black">?action=latest</code>.
              </li>
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">4. Revoke / Delete</span>
                Click <strong className="text-black">Revoke</strong> or <strong className="text-black">Delete</strong> in the keys table above anytime access ends.
              </li>
            </ol>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-[#FAFAFA] border border-zinc-200 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-700">
                    Agent / Training Script Setup
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopySnippet('script', scriptSnippet)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedTarget === 'script' ? (
                      <>
                        <Check className="w-3 h-3 text-black" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-black" />
                        <span>Copy Script</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 rounded-md bg-white border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                  {scriptSnippet}
                </pre>
              </div>

              <div className="p-4 rounded-lg bg-[#FAFAFA] border border-zinc-200 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-700">
                    Quick curl Fetch Snippet
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopySnippet('curl', curlSnippet)}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white text-black hover:bg-zinc-100 border border-zinc-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedTarget === 'curl' ? (
                      <>
                        <Check className="w-3 h-3 text-black" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-black" />
                        <span>Copy curl</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 rounded-md bg-white border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                  {curlSnippet}
                </pre>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-zinc-700">
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">1. Add Modal Secret</span>
                In Modal Dashboard → <strong className="text-black">Secrets</strong>, create <code className="font-mono text-black">craftly-corpus-secrets</code> with <code className="font-mono text-black">CRAFTLY_CLI_KEY</code>.
              </li>
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">2. Fetch Signed URL</span>
                The function calls <code className="font-mono text-black">?action=latest</code> with <code className="font-mono text-black">Authorization: Bearer &lt;YOUR_CLI_KEY&gt;</code>.
              </li>
              <li className="p-3 rounded-lg bg-[#FAFAFA] border border-zinc-200">
                <span className="font-mono font-bold text-black block mb-1">3. Extract &amp; Train</span>
                Downloads <code className="font-mono text-black">corpus.zip</code> into <code className="font-mono text-black">/tmp/corpus_data</code> (or <code className="font-mono text-black">/vol/corpus_data</code>) and starts training.
              </li>
            </ol>

            <div className="p-4 rounded-lg bg-[#FAFAFA] border border-zinc-200 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-700">
                  Modal Notebook / Function (Python)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopySnippet('modal', modalSnippet)}
                  className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-black text-white hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedTarget === 'modal' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-white" />
                      <span>Copied Modal Code</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-white" />
                      <span>Copy Modal Code</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-md bg-white border border-zinc-200 text-[11px] font-mono text-black overflow-x-auto select-all leading-relaxed">
                {modalSnippet}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
