import React, { useEffect, useRef, useState } from 'react';
import { useActiveSeconds } from '../review.controller';
import { addHighlight, approvalBlockReason } from '../review.model';
import type { ReviewHighlight, ReviewItem, ReviewSubmission } from '../review.types';
import { ReviewCaseViewer } from './ReviewCaseViewer';
import { ReviewRubricForm } from './ReviewRubricForm';

const cardClass = 'rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5';

/** One case under review: the case on the left, the rubric beside it (below on phones). Keyed per assignment. */
export const ReviewWorkspace: React.FC<{
  item: ReviewItem;
  saving: boolean;
  onSubmit: (review: ReviewSubmission, seconds: number) => Promise<boolean>;
  onSkipRequest: () => void;
}> = ({ item, saving, onSubmit, onSkipRequest }) => {
  const [highlights, setHighlights] = useState<ReviewHighlight[]>([]);
  const timer = useActiveSeconds(item.assignmentId);
  const top = useRef<HTMLDivElement>(null);
  // A new case starts at its first message, not where the last one was scrolled to.
  useEffect(() => {
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  }, []);

  return (
    <div ref={top} className="grid scroll-mt-4 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className={cardClass}>
        <ReviewCaseViewer
          reviewCase={item.reviewCase}
          gateFlags={item.gateFlags}
          highlights={highlights}
          onFlag={(messageIndex, quote) => setHighlights((list) => addHighlight(list, messageIndex, quote))}
        />
      </div>
      <div className={`${cardClass} lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto`}>
        <ReviewRubricForm
          saving={saving}
          approvalBlock={approvalBlockReason(item)}
          seconds={timer.seconds}
          highlights={highlights}
          onHighlightsChange={setHighlights}
          onSubmit={(review) => onSubmit(review, timer.read())}
          onSkipRequest={onSkipRequest}
        />
      </div>
    </div>
  );
};
