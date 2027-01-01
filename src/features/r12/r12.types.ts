import type { CheckerState } from './r12.checkerStamp';

export interface R12Summary {
  format_version: 'r12.1-zip/1';
  case_count: number;
  tasks: Record<string, number>;
  languages: Record<string, number>;
  difficulties?: Record<string, number>;
  multiturn_10plus: number;
  tools_chain_count: number;
  tools_with_recovery: number;
  noise_cases: number;
  noise_late_correction: number;
  program_test_cases: number;
  long_doc_cases?: number;
  repo_agent_cases?: number;
  total_tool_turns?: number;
  reasoned_tool_turns?: number;
  tool_reasoning_cases?: number;
  repo_grounded_cases?: number;
  frontier_32k_cases?: number;
  multi_exhibit_cases?: number;
  multi_exhibit_2plus_cases?: number;
  grounding_cases?: number;
  receipt_verified_cases?: number;
  presentation_cases?: number;
  explanation_cases?: number;
  assistant_chars?: number;
  tool_chars?: number;
  family_count?: number;
  max_exhibit_chars?: number;
  multi_file_repo_cases?: number;
  max_repo_files?: number;
  open_license_cases?: number;
  unique_system_prompts?: number;
  rubric_cases?: number;
  /** Shape keys per case_id for the templated-work check; the database moves them out (r12.caseShape.ts). */
  shape_keys?: Record<string, number[]>;
  /** Whether corpus_check.py passed exactly these files (r12.checkerStamp.ts). */
  checker?: CheckerState;
  /** R12.5 replay check: reported until it is enforced (see r12.replayGate.ts). */
  replay?: { checked_cases: number; failed_cases: number; reasons: string[]; enforced_from: string };
}

export interface R12ValidationResult {
  valid: boolean;
  defects: string[];
  batchId: string | null;
  caseIds: string[];
  caseRawHashes: string[];
  summary: R12Summary | null;
}

export interface R12MutableCounters {
  tasks: Record<string, number>;
  languages: Record<string, number>;
  difficulties: Record<string, number>;
  multiturn10Plus: number;
  toolsChainCount: number;
  toolsWithRecovery: number;
  noiseCases: number;
  noiseLateCorrection: number;
  programTestCases: number;
  longDocCases: number;
  repoAgentCases: number;
  repoGroundedCases: number;
  frontier32kCases: number;
  multiExhibitCases: number;
  multiExhibit2PlusCases: number;
  groundingCases: number;
  receiptVerifiedCases: number;
  presentationCases: number;
  explanationCases: number;
  assistantChars: number;
  toolChars: number;
  maxExhibitChars: number;
  multiFileRepoCases: number;
  maxRepoFiles: number;
  openLicenseCases: number;
  uniqueSystemPrompts: Set<string>;
  totalToolTurns: number;
  reasonedToolTurns: number;
  toolReasoningCases: number;
}

/** What one case says about itself, for the checks over a whole batch. */
export interface CaseMetaSummary {
  familyId: string;
  templateId: string;
  split: string;
  skill: string;
  hasGrounding: boolean;
}
