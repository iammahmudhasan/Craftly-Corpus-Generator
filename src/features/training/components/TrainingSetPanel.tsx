import React from 'react';
import { useTrainingExports, useTrainingPolicy } from '../training.controller';
import { TrainingExportsList } from './TrainingExportsList';
import { TrainingPolicyForm } from './TrainingPolicyForm';
import { TrainingPreviewCard } from './TrainingPreviewCard';

const cardClass = 'min-w-0 rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5';

/**
 * Admin view: choose which cases go into training based on human review and contributor
 * tiers, preview the result, and freeze it into a reproducible export.
 */
export const TrainingSetPanel: React.FC = () => {
  const t = useTrainingPolicy();
  const x = useTrainingExports();
  const error = t.error ?? x.error;

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className={cardClass}>
          <TrainingPolicyForm policy={t.policy} onChange={t.setPolicy} onReset={t.reset} />
        </div>
        <div className={`${cardClass} lg:sticky lg:top-6`}>
          <TrainingPreviewCard summary={t.summary} loading={t.loading} />
        </div>
      </div>
      <TrainingExportsList
        policy={t.policy}
        disabled={t.invalid}
        exports={x.exports}
        creating={x.creating}
        downloadingId={x.downloadingId}
        onCreate={x.create}
        onDownload={x.download}
      />
      <p className="break-words text-[12px] leading-relaxed text-zinc-500">
        Use a manifest with <code className="rounded bg-zinc-100 px-1">python static-suite/r12_sft_export.py zips/ --out-dir out/ --quality-manifest manifest.json</code>. Cases
        are matched by archive SHA-256; each row gets a <code className="rounded bg-zinc-100 px-1">weight</code>.
      </p>
    </div>
  );
};
