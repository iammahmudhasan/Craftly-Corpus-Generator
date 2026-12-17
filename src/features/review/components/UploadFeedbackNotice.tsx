import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useUnreadProblemCount } from '../reviewCoaching.controller';

/** Shown above the upload area while the contributor has unread review results that need fixes. */
export const UploadFeedbackNotice: React.FC = () => {
  const { count } = useUnreadProblemCount();
  if (count === 0) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
      <p className="text-[13px] leading-snug text-amber-900">
        <span className="font-semibold">
          {count} of your reviewed case{count === 1 ? '' : 's'} need{count === 1 ? 's' : ''} attention.
        </span>{' '}
        Read them in <span className="font-semibold">Review results</span> below before your next upload, so the same problems don't repeat.
      </p>
    </div>
  );
};
