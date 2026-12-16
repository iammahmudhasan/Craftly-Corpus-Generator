import React from 'react';
import { BookOpen, Layers, ShieldCheck, Terminal, Trash2 } from 'lucide-react';
import type { UploadViewScope } from '../../../../lib/bulkDelete';

interface UploadsScopeTabsProps {
  effectiveViewScope: UploadViewScope;
  canManageTraining: boolean;
  activeCount: number;
  qualityCheckCount: number;
  trainingCount: number;
  trashedCount: number;
  onSwitchViewScope: (nextScope: UploadViewScope) => void;
}

/**
 * Scope tab strip for Active, Quality Check, Training, and Trash archive views.
 */
export const UploadsScopeTabs: React.FC<UploadsScopeTabsProps> = ({
  effectiveViewScope,
  canManageTraining,
  activeCount,
  qualityCheckCount,
  trainingCount,
  trashedCount,
  onSwitchViewScope,
}) => (
  <div
    role="tablist"
    aria-label="Corpus archive views"
    className="inline-flex min-w-max items-center h-9 sm:h-8 p-0.5 rounded-lg bg-zinc-100 border border-zinc-200"
  >
    <button
      type="button"
      role="tab"
      aria-selected={effectiveViewScope === 'active'}
      onClick={() => onSwitchViewScope('active')}
      className={`inline-flex items-center h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
        effectiveViewScope === 'active' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
      }`}
    >
      Active<span className="ml-1 opacity-70">{activeCount.toLocaleString()}</span>
    </button>
    {canManageTraining && (
      <>
        <button
          type="button"
          role="tab"
          aria-selected={effectiveViewScope === 'quality_check'}
          onClick={() => onSwitchViewScope('quality_check')}
          className={`inline-flex items-center space-x-1.5 h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
            effectiveViewScope === 'quality_check'
              ? 'bg-black text-white shadow-xs'
              : 'text-zinc-600 hover:text-black'
          }`}
        >
          <ShieldCheck className="w-3 h-3" />
          <span>Quality Check<span className="ml-1 opacity-70">{qualityCheckCount.toLocaleString()}</span></span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={effectiveViewScope === 'training'}
          onClick={() => onSwitchViewScope('training')}
          className={`inline-flex items-center space-x-1.5 h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
            effectiveViewScope === 'training' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
          }`}
        >
          <Layers className="w-3 h-3" />
          <span>Training<span className="ml-1 opacity-70">{trainingCount.toLocaleString()}</span></span>
        </button>
      </>
    )}
    <button
      type="button"
      role="tab"
      aria-selected={effectiveViewScope === 'trash'}
      onClick={() => onSwitchViewScope('trash')}
      className={`inline-flex items-center space-x-1.5 h-full px-3 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap transition-colors ${
        effectiveViewScope === 'trash' ? 'bg-black text-white shadow-xs' : 'text-zinc-600 hover:text-black'
      }`}
    >
      <Trash2 className="w-3 h-3" />
      <span>Trash<span className="ml-1 opacity-70">{trashedCount.toLocaleString()}</span></span>
    </button>
  </div>
);

/**
 * Admin-only Training Queue CLI / Notebook quick-launch banner.
 */
export const UploadsTrainingQueueBanner: React.FC<{ onOpenGuide: () => void }> = ({
  onOpenGuide,
}) => (
  <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-white border border-zinc-200 flex flex-wrap items-center justify-between gap-2.5">
    <div className="flex items-center gap-2 text-xs text-zinc-700 min-w-0">
      <Terminal className="w-3.5 h-3.5 text-black shrink-0" />
      <span>
        Pull strictly <strong className="text-black">Training Queue</strong> batches (separate from{' '}
        <code className="font-mono text-[11px] bg-zinc-100 px-1 rounded">--all-batches</code> testing) into Colab, Modal, or GPU scripts using{' '}
        <code className="font-mono text-[11px] bg-zinc-100 px-1 rounded">?action=training_queue</code>.
      </span>
    </div>
    <button
      type="button"
      onClick={onOpenGuide}
      className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-black hover:bg-zinc-800 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
    >
      <BookOpen className="w-3 h-3 text-white" />
      <span>Training API / Notebook Guide</span>
    </button>
  </div>
);
