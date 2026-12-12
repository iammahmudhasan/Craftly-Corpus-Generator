import type { CorpusLeaderboardRow } from '../../lib/workspaceLeaderboard';

export type {
  ContributorSummaryLike,
  CorpusLeaderboardRow,
  RankedLeaderboardEntry,
} from '../../lib/workspaceLeaderboard';

export interface OwnUploadSummaryRecord {
  file_size_bytes?: number | null;
  training_status?: string | null;
  quality_status?: string | null;
  status?: string | null;
  created_at?: string | null;
}

export interface UseCorpusLeaderboardParams {
  isAdmin: boolean;
  currentUserId: string | null;
  currentUserName?: string | null;
  refreshTrigger?: number;
  statsTable: string;
  edgeAction: string;
  seedInitialRows: (
    currentUserId: string | null,
    isAdmin: boolean
  ) => CorpusLeaderboardRow[];
  subscribeSync: (
    listener: (rows: CorpusLeaderboardRow[]) => void
  ) => () => void;
}
