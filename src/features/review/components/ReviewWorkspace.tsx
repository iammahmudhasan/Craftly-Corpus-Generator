import React, { useState } from 'react';
import { useActiveSeconds } from '../review.controller';
import { addHighlight } from '../review.model';
import type { ReviewHighlight, ReviewItem, ReviewSubmission } from '../review.types';
import { ReviewCaseViewer } from './ReviewCaseViewer';
import { ReviewRubricForm } from './ReviewRubricForm';

const cardClass = 'rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5';

/** One case under review: the case on the left, the rubric beside it (below on phones). Keyed per assignment. */
export const ReviewWorkspace: React.FC<{
  item: ReviewItem;
  saving: boolean;
  onSubmit: (review: ReviewSubmission, seconds: number) => Promise<boolean>;
}> = ({ item, saving, onSubmit }) => {
  const [highlights, setHighlights] = useState<ReviewHighlight[]>([]);
  const timer = useActiveSeconds(item.assignmentId);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
      <div className={cardClass}>
        <ReviewCaseViewer
          reviewCase={item.reviewCase}
          highlights={highlights}
          onFlag={(messageIndex, quote) => setHighlights((list) => addHighlight(list, messageIndex, quote))}
        />
      </div>
      <div className={`${cardClass} lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto`}>
        <ReviewRubricForm
          saving={saving}
          seconds={timer.seconds}
          highlights={highlights}
          onHighlightsChange={setHighlights}
          onSubmit={(review) => onSubmit(review, timer.read())}
        />
      </div>
    </div>
  );
};
