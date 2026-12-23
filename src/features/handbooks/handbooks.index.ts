import type { HandbookEntry } from './handbooks.types';

/**
 * Every position that has a book, in the order of the SOP. Each needs content/<key>.bn.md and
 * content/<key>.en.md. A book is published when the Interim CEO has read it (docs/decisions/0049).
 */
export const HANDBOOKS: HandbookEntry[] = [
  { key: 'operations_bangla_language_data_specialist', title: 'Bangla Language Data Specialist', team: 'Data', department: 'operations', published: false },
  { key: 'operations_data_quality_reviewer', title: 'Data Quality Reviewer', team: 'Data', department: 'operations', published: false },
  { key: 'operations_subject_matter_expert', title: 'Subject Matter Expert', team: 'Data', department: 'operations', published: false },
  { key: 'operations_ai_evaluation_engineer', title: 'AI Evaluation Engineer', team: 'Data', department: 'operations', published: false },
  { key: 'operations_data_engineer', title: 'Data Engineer', team: 'Data', department: 'operations', published: false },
];
