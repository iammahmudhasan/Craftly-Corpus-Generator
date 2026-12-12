import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import type { QualityStatus, TrainingStatus, UploadStatus } from '../../../../types/database';

export function renderStatusOptionIcon(value: string) {
  switch (value) {
    case 'queued':
      return <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
    case 'in_quality_check':
      return <ShieldCheck className="w-3.5 h-3.5 text-zinc-700 shrink-0" />;
    case 'needs_fix':
      return <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
    case 'quality_passed':
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
    case 'in_training':
      return <Loader2 className="w-3.5 h-3.5 text-black shrink-0" />;
    case 'completed':
      return <CheckCircle2 className="w-3.5 h-3.5 text-black shrink-0" />;
    case 'failed':
      return <AlertCircle className="w-3.5 h-3.5 text-zinc-400 shrink-0" />;
    default:
      return <Layers className="w-3.5 h-3.5 text-zinc-500 shrink-0" />;
  }
}

// Strict Monochrome Light-Mode Status Badges (module-level so rows never recreate it)
export function renderStatusBadge(
  status: UploadStatus,
  trainingStatus?: TrainingStatus,
  qualityStatus?: QualityStatus,
  inQualityQueue?: boolean,
  fullWidth = false
) {
  const widthClass = fullWidth ? 'w-full justify-start' : '';
  if (status === 'failed') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-medium bg-white text-zinc-500 border border-zinc-200 line-through whitespace-nowrap shrink-0 ${widthClass}`}
      >
        <AlertCircle className="w-3 h-3 text-zinc-400 shrink-0" />
        <span>Failed</span>
      </span>
    );
  }
  if (inQualityQueue) {
    if (qualityStatus === 'needs_fix') {
      return (
        <span
          className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-semibold bg-amber-50 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0 ${widthClass}`}
        >
          <AlertCircle className="w-3 h-3 text-amber-700 shrink-0" />
          <span>Needs Fix</span>
        </span>
      );
    }
    if (qualityStatus === 'quality_passed') {
      return (
        <span
          className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-semibold bg-emerald-50 text-emerald-900 border border-emerald-300 whitespace-nowrap shrink-0 ${widthClass}`}
        >
          <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
          <span>QC Passed</span>
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-medium bg-zinc-100 text-zinc-900 border border-zinc-300 whitespace-nowrap shrink-0 ${widthClass}`}
      >
        <ShieldCheck className="w-3 h-3 text-zinc-700 shrink-0" />
        <span>Quality Check</span>
      </span>
    );
  }
  if (trainingStatus === 'in_training' || status === 'processing') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-medium bg-zinc-100 text-black border border-zinc-300 whitespace-nowrap shrink-0 ${widthClass}`}
      >
        <Loader2 className="w-3 h-3 text-black animate-spin shrink-0" />
        <span>In Training</span>
      </span>
    );
  }
  if (trainingStatus === 'completed' || status === 'completed') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[11px] font-mono font-semibold bg-black text-white border border-black whitespace-nowrap shrink-0 ${widthClass}`}
      >
        <CheckCircle2 className="w-3 h-3 text-white shrink-0" />
        <span>Completed</span>
      </span>
    );
  }
  if (qualityStatus === 'quality_passed') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-mono font-medium bg-zinc-100 text-black border border-zinc-300 whitespace-nowrap shrink-0 ${widthClass}`}
      >
        <ShieldCheck className="w-3 h-3 text-black shrink-0" />
        <span>QC Passed</span>
      </span>
    );
  }
  if (qualityStatus === 'needs_fix') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-mono font-medium bg-white text-black border border-zinc-400 whitespace-nowrap shrink-0 ${widthClass}`}
      >
        <AlertCircle className="w-3 h-3 text-black shrink-0" />
        <span>Needs Fix</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-mono font-medium bg-[#FAFAFA] text-zinc-700 border border-zinc-200 whitespace-nowrap shrink-0 ${widthClass}`}
    >
      <Clock className="w-3 h-3 text-zinc-500 shrink-0" />
      <span>Queued</span>
    </span>
  );
}
