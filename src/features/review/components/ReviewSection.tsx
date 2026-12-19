import React, { useCallback, useState } from 'react';
import { ClipboardCheck, ShieldAlert } from 'lucide-react';
import { SignupRequestsPanel } from '../../signups';
import { CodingTasksAdminPanel } from '../../tasks';
import { TrainingSetPanel } from '../../training';
import { CoachingPanel } from './CoachingPanel';
import { ContributorQualityPanel } from './ContributorQualityPanel';
import { DisputesPanel } from './DisputesPanel';
import { FlaggedArchivesSection } from './FlaggedArchivesSection';
import { ReviewerQualityPanel } from './ReviewerQualityPanel';
import { ReviewPriorityPanel } from './ReviewPriorityPanel';
import { ReviewQueuePanel } from './ReviewQueuePanel';

type ReviewTab = 'queue' | 'priority' | 'tasks' | 'signups' | 'disputes' | 'reviewers' | 'contributors' | 'coaching' | 'training';

const TABS: readonly { id: ReviewTab; label: string }[] = [
  { id: 'queue', label: 'Queue' },
  { id: 'priority', label: 'Priority' },
  { id: 'tasks', label: 'Coding tasks' },
  { id: 'signups', label: 'Sign-ups' },
  { id: 'disputes', label: 'Disputes' },
  { id: 'reviewers', label: 'Reviewer quality' },
  { id: 'contributors', label: 'Contributors' },
  { id: 'coaching', label: 'Coaching' },
  { id: 'training', label: 'Training set' },
];

/** Admin-only human QA: score sampled cases on a rubric and track contributor quality. */
export const ReviewSection: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => {
  const [tab, setTab] = useState<ReviewTab>('queue');
  const [refreshKey, setRefreshKey] = useState(0);
  const bump = useCallback(() => setRefreshKey((k) => k + 1), []);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-zinc-200 bg-white px-6 py-12 text-center">
        <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-zinc-400" />
        <p className="text-[15px] font-semibold text-black">Admins only</p>
        <p className="mt-1 text-[13px] text-zinc-500">Case review is available to workspace admins.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex items-start gap-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100">
          <ClipboardCheck className="h-5 w-5 text-black" />
        </span>
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold tracking-tight text-black sm:text-2xl">
            Case Review
            <span className="rounded-full bg-black px-2 py-0.5 text-[10px] font-semibold uppercase leading-none tracking-wide text-white">
              Admin
            </span>
          </h1>
          <p className="mt-0.5 text-[13px] text-zinc-500">
            Blind, rubric-scored review of real cases. You never review your own uploads.
          </p>
        </div>
      </header>

      <div role="tablist" aria-label="Review views" className="flex max-w-full overflow-x-auto rounded-xl bg-zinc-100 p-1 sm:inline-flex">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`h-8 shrink-0 rounded-lg px-3.5 text-[13px] font-semibold transition-colors cursor-pointer ${
              tab === t.id ? 'bg-white text-black shadow-xs' : 'text-zinc-500 hover:text-black'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* The queue stays mounted so the open case and its timer survive a tab switch. */}
      <div hidden={tab !== 'queue'}>
        <ReviewQueuePanel onReviewSaved={bump} />
      </div>
      {tab === 'priority' && <ReviewPriorityPanel refreshKey={refreshKey} />}
      {tab === 'disputes' && <DisputesPanel refreshKey={refreshKey} onResolved={bump} />}
      {tab === 'reviewers' && <ReviewerQualityPanel refreshKey={refreshKey} />}
      {tab === 'coaching' && <CoachingPanel refreshKey={refreshKey} />}
      {tab === 'training' && <TrainingSetPanel />}
      {tab === 'tasks' && <CodingTasksAdminPanel refreshKey={refreshKey} />}
      {tab === 'signups' && <SignupRequestsPanel refreshKey={refreshKey} />}
      {tab === 'contributors' && (
        <div className="space-y-5">
          <FlaggedArchivesSection refreshKey={refreshKey} />
          <ContributorQualityPanel refreshKey={refreshKey} />
        </div>
      )}
    </div>
  );
};
