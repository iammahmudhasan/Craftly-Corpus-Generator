import React from 'react';
import { ExemplarLibraryCard, MyReviewFeedbackCard, UploadFeedbackNotice } from '../features/review';
import { SubjectsCard } from '../features/subjects';
import { MyCodingTasksCard } from '../features/tasks';
import { UploadDiagnosticsCard } from '../features/uploads';
import { CorpusLeaderboardCard } from './CorpusLeaderboardCard';
import { R12MixCard } from './R12MixCard';
import { UploadZone } from './UploadZone';
import { UploadsTable } from './UploadsTable';
import { TrainingSectionShell } from './WorkspaceSections';

interface TrainingPageProps extends Omit<React.ComponentProps<typeof TrainingSectionShell>, 'children'> {
  refreshKey: number;
  onUploadSuccess: () => void;
  userId: string;
  displayName: string;
}

/** Training: upload, the upload list, the leaderboard and what comes back from review. */
export const TrainingPage: React.FC<TrainingPageProps> = ({ refreshKey, onUploadSuccess, userId, displayName, ...shell }) => {
  const { isAdmin, adminViewMode } = shell;
  return (
    <TrainingSectionShell {...shell}>
      <UploadFeedbackNotice />

      <SubjectsCard />

      <section aria-label="Upload Corpus Archive">
        <UploadZone onUploadSuccess={onUploadSuccess} />
      </section>

      <section aria-label="Corpus Upload History">
        <UploadsTable adminFilterMineOnly={adminViewMode === 'mine'} refreshTrigger={refreshKey} />
      </section>

      <section aria-label="Live Corpus Leaderboard">
        <CorpusLeaderboardCard isAdmin={isAdmin} currentUserId={userId} currentUserName={displayName} refreshTrigger={refreshKey} />
      </section>

      <MyReviewFeedbackCard />

      <MyCodingTasksCard />

      <ExemplarLibraryCard />

      {isAdmin && adminViewMode !== 'mine' && (
        <section aria-label="Live Upload Failure Diagnostics">
          <UploadDiagnosticsCard isAdmin={isAdmin} userId={userId} refreshTrigger={refreshKey} />
        </section>
      )}

      {isAdmin && (
        <section aria-label="Next 5000 r12.1 Mix Progress">
          <R12MixCard refreshTrigger={refreshKey} />
        </section>
      )}
    </TrainingSectionShell>
  );
};
