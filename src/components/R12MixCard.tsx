import React, { useCallback, useEffect, useState } from 'react';
import { Layers, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface R12MixStats {
  format_version: string;
  total_batches: number;
  total_cases: number;
  tasks: Record<string, number>;
  languages: Record<string, number>;
  multiturn_10plus: number;
  tools_with_recovery: number;
  noise_cases: number;
  noise_late_correction: number;
  program_test_cases: number;
  long_doc_cases?: number;
  frontier_32k_cases?: number;
  multi_exhibit_cases?: number;
  multi_file_repo_cases?: number;
  total_tool_turns?: number;
  reasoned_tool_turns?: number;
  tool_reasoning_cases?: number;
}

interface MixCategorySpec {
  key: string;
  label: string;
  targetPct: number;
  tasks: string[];
  subMetric?: (stats: R12MixStats, bucketTotal: number) => string | null;
}

const MIX_BUCKETS: MixCategorySpec[] = [
  {
    key: 'multiturn',
    label: 'Multi-turn conversations',
    targetPct: 20,
    tasks: ['conversation.multiturn'],
    subMetric: (s, n) => (n > 0 ? `${s.multiturn_10plus} w/ 10+ turns` : 'target ≥25% 10+ turns'),
  },
  {
    key: 'tools',
    label: 'Dependent tool-call chains',
    targetPct: 20,
    tasks: ['tools.chain'],
    subMetric: (s, n) => {
      if (n <= 0) return 'target ≥10% failure/recovery';
      const rec = `${s.tools_with_recovery} w/ recovery`;
      const totTurns = Number(s.total_tool_turns ?? 0);
      if (totTurns <= 0) return rec;
      const pct = ((Number(s.reasoned_tool_turns ?? 0) / totTurns) * 100).toFixed(0);
      return `${rec} • ${pct}% reasoned tool calls`;
    },
  },
  {
    key: 'research',
    label: 'Web research & safety/abstain',
    targetPct: 20,
    tasks: ['research.web', 'discovery.search', 'safety.injection', 'abstain'],
  },
  {
    key: 'problems',
    label: 'Propose-check-improve',
    targetPct: 15,
    tasks: ['code.write', 'code.debug', 'reasoning.math'],
    subMetric: (s) => {
      const base = `${s.program_test_cases} w/ program_tests`;
      const multiRepo = Number(s.multi_file_repo_cases ?? 0);
      return multiRepo > 0 ? `${base} • ${multiRepo} w/ 15+ file repos` : base;
    },
  },
  {
    key: 'documents',
    label: 'Document & table work',
    targetPct: 15,
    tasks: ['documents.read', 'documents.create'],
    subMetric: (s, n) => {
      if (n <= 0) return null;
      const longDocs = Number(s.long_doc_cases ?? 0);
      const frontier = Number(s.frontier_32k_cases ?? 0);
      if (longDocs === 0 && frontier === 0) return null;
      return `${longDocs} long-doc • ${frontier} 32K+ tok`;
    },
  },
  {
    key: 'structured',
    label: 'Structured output',
    targetPct: 10,
    tasks: ['output.structured'],
  },
];

interface R12MixCardProps {
  refreshTrigger?: number;
}

export const R12MixCard: React.FC<R12MixCardProps> = ({ refreshTrigger = 0 }) => {
  const [stats, setStats] = useState<R12MixStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadMix = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const { data, error } = await supabase.rpc('get_corpus_r12_mix_stats');
      if (!error && data && typeof data === 'object') {
        setStats(data as R12MixStats);
      }
    } catch {
      // Non-fatal if RPC is unavailable during local test
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadMix(false);
  }, [loadMix, refreshTrigger]);

  const totalBatches = Number(stats?.total_batches ?? 0);
  const totalCases = Number(stats?.total_cases ?? 0);
  const bnCases = Number(stats?.languages?.bn ?? 0);
  const mixedCases = Number(stats?.languages?.mixed ?? 0);
  const bnPct = totalCases > 0 ? ((bnCases + mixedCases) / totalCases) * 100 : 0;

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4 border-b border-zinc-200">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl border border-zinc-200 bg-[#FAFAFA] flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4 text-black" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[15px] font-bold tracking-tight text-black">
                Next 5,000 r12.1-zip/1 Mix Progress
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border border-zinc-200 bg-[#FAFAFA] text-zinc-700">
                Target: 5,000 zips • ≥40% Bangla • 10–100 cases/zip
              </span>
            </div>
            <p className="text-[12px] text-zinc-500 mt-0.5">
              Live category coverage across accepted <code className="font-mono">r12.1-zip/1</code> batches.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadMix(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-black hover:bg-[#FAFAFA] text-xs font-medium text-black transition-colors cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              r12.1 Zips / 5,000
            </div>
            <div className="mt-1 text-lg font-bold text-black tabular-nums">
              {loading ? '—' : totalBatches.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Verified Cases
            </div>
            <div className="mt-1 text-lg font-bold text-black tabular-nums">
              {loading ? '—' : totalCases.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Bangla / Mixed Share
            </div>
            <div className="mt-1 text-lg font-bold text-black tabular-nums">
              {loading ? '—' : `${bnPct.toFixed(1)}%`}
              <span className="ml-1.5 text-[11px] font-normal text-zinc-500">target ≥40%</span>
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-3.5 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Noise / Late Fixes
            </div>
            <div className="mt-1 text-lg font-bold text-black tabular-nums">
              {loading || !stats ? '—' : `${stats.noise_cases} / ${stats.noise_late_correction}`}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {MIX_BUCKETS.map((bucket) => {
            const count = bucket.tasks.reduce((sum, t) => sum + Number(stats?.tasks?.[t] ?? 0), 0);
            const actualPct = totalCases > 0 ? (count / totalCases) * 100 : 0;
            const fillPct = Math.min(100, (actualPct / bucket.targetPct) * 100);
            const sub = stats && bucket.subMetric ? bucket.subMetric(stats, count) : null;

            return (
              <div key={bucket.key} className="rounded-xl border border-zinc-200 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-black">{bucket.label}</span>
                  <span className="tabular-nums text-zinc-600">
                    {actualPct.toFixed(1)}% <span className="text-zinc-400">/ {bucket.targetPct}%</span> ({count})
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-black transition-all duration-300"
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
                {sub && <div className="mt-1 text-[11px] text-zinc-500">{sub}</div>}
              </div>
            );
          })}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-[#FAFAFA] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-700">
              R12.3 Wave 2 Human Supply Floors (14 Dec)
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] text-zinc-600">
              <span className="px-2 py-0.5 rounded-md bg-white border border-zinc-200">Bangla ≥35% (+950 3-turn)</span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-zinc-200">Multi-turn ≥15%</span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-zinc-200">Clarification ≥1% (~160+)</span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-zinc-200">Decline ≥2% (~350+)</span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-zinc-200">Long 4K+ ≥5% (~308)</span>
            </div>
          </div>
          <a
            href="/r12.3-wave2-human-supply-guide.md"
            download="r12.3-wave2-human-supply-guide.md"
            className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:border-black text-xs font-semibold text-black transition-colors shrink-0"
          >
            Wave 2 Bangla Guide (.md)
          </a>
        </div>
      </div>
    </div>
  );
};
