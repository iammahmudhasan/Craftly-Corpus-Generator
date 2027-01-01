/** One row of `member_quality_board`: counts over the stored archives in the present format. */
export interface MemberQuality {
  user_id: string;
  name: string;
  avatar_url: string | null;
  position: string | null;
  archives: number;
  /** Archives in the format before R12: counted, never scored, and not used for training. */
  old_archives: number;
  cases: number;
  /** Cases compared with all others, and how many of them repeat another with other names or numbers. */
  compared: number;
  repeated: number;
  /** Archives in which a fifth or more of the cases repeat another. */
  augmented_archives: number;
  week_compared: number;
  week_repeated: number;
  /** Cases whose pages, tool results and numbers were replayed, and how many of them failed. */
  checked: number;
  failed: number;
  flagged: number;
  refused_attempts: number;
  reviewed: number;
  approved: number;
  last_upload_at: string | null;
}

export type QualityLabel = 'original' | 'partly' | 'augmented' | 'unknown';

export interface ScoredMember extends MemberQuality {
  /** 0 to 100, or null when nothing was compared yet. */
  score: number | null;
  parts: { original: number; checked: number; clean: number } | null;
  augmentedPct: number | null;
  weekPct: number | null;
  label: QualityLabel;
  /** Too few cases to judge somebody by. */
  fewCases: boolean;
}

export type QualitySort = 'score' | 'archives' | 'augmented';
