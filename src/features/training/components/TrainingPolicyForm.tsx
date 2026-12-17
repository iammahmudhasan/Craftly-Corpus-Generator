import React from 'react';
import { RotateCcw } from 'lucide-react';
import { FORMATS, TIERS } from '../training.constants';
import { toggleIn } from '../training.model';
import type { TrainingPolicy } from '../training.types';

const chip = (on: boolean) =>
  `h-8 rounded-full border px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
    on ? 'border-black bg-black text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
  }`;

/** Quality policy: which reviewed and unreviewed cases go into training, and their weights. */
export const TrainingPolicyForm: React.FC<{
  policy: TrainingPolicy;
  onChange: (p: TrainingPolicy) => void;
  onReset: () => void;
}> = ({ policy, onChange, onReset }) => (
  <div className="space-y-5">
    <div className="flex items-center justify-between">
      <h3 className="text-[14px] font-semibold text-black">Quality policy</h3>
      <button type="button" onClick={onReset} className="inline-flex items-center gap-1 text-[12px] font-semibold text-zinc-500 hover:text-black cursor-pointer">
        <RotateCcw className="h-3.5 w-3.5" /> Defaults
      </button>
    </div>

    <label className="block">
      <span className="flex items-baseline justify-between text-[13px] font-semibold text-black">
        Minimum score for reviewed cases
        <span className="tabular-nums">{policy.min_overall.toFixed(1)}</span>
      </span>
      <span className="block text-[11.5px] text-zinc-500">Reviewed cases are kept only if approved and at or above this score.</span>
      <input
        type="range"
        min={1}
        max={5}
        step={0.1}
        value={policy.min_overall}
        onChange={(e) => onChange({ ...policy, min_overall: Number(e.target.value) })}
        className="mt-2 w-full accent-black"
      />
    </label>

    <fieldset>
      <legend className="text-[13px] font-semibold text-black">Archive formats</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {FORMATS.map((f) => (
          <button key={f.id} type="button" title={f.hint} aria-pressed={policy.formats.includes(f.id)} onClick={() => onChange({ ...policy, formats: toggleIn(policy.formats, f.id) })} className={chip(policy.formats.includes(f.id))}>
            {f.label}
          </button>
        ))}
      </div>
    </fieldset>

    <fieldset>
      <legend className="text-[13px] font-semibold text-black">Unreviewed cases: by contributor tier</legend>
      <p className="text-[11.5px] text-zinc-500">Most cases are never reviewed. Choose whose unreviewed cases to trust, and how much (weight 0–1).</p>
      <ul className="mt-2 space-y-1.5">
        {TIERS.map((t) => {
          const on = policy.unreviewed_tiers.includes(t.id);
          return (
            <li key={t.id} className="flex items-center gap-2">
              <button type="button" aria-pressed={on} title={t.hint} onClick={() => onChange({ ...policy, unreviewed_tiers: toggleIn(policy.unreviewed_tiers, t.id) })} className={`${chip(on)} w-24`}>
                {t.label}
              </button>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                disabled={!on}
                aria-label={`${t.label} weight`}
                value={policy.tier_weights[t.id]}
                onChange={(e) => onChange({ ...policy, tier_weights: { ...policy.tier_weights, [t.id]: Number(e.target.value) } })}
                className="h-8 w-20 rounded-lg border border-zinc-200 px-2 text-right text-[12.5px] tabular-nums disabled:opacity-40 focus:border-black focus:outline-none"
              />
              <span className="hidden min-w-0 flex-1 truncate text-[11.5px] text-zinc-500 sm:block">{t.hint}</span>
            </li>
          );
        })}
      </ul>
    </fieldset>

    <label className="flex items-start gap-2.5">
      <input type="checkbox" checked={policy.exclude_flagged} onChange={(e) => onChange({ ...policy, exclude_flagged: e.target.checked })} className="mt-0.5 h-4 w-4 accent-black" />
      <span>
        <span className="block text-[13px] font-semibold text-black">Drop flagged archives</span>
        <span className="block text-[11.5px] text-zinc-500">
          When review finds a rejected case, two cases needing fixes, or half the reviewed cases defective, the archive's unreviewed cases are dropped. Its human-approved cases are kept.
        </span>
      </span>
    </label>
  </div>
);
