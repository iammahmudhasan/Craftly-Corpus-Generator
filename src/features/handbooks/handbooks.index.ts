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
  { key: 'operations_pre_training_engineer', title: 'Pre-training Engineer', team: 'Model', department: 'operations', published: false },
  { key: 'operations_supervised_fine_tuning_engineer', title: 'Supervised Fine-Tuning Engineer', team: 'Model', department: 'operations', published: false },
  { key: 'operations_inference_serving_engineer', title: 'Inference & Serving Engineer', team: 'Model', department: 'operations', published: false },
  { key: 'operations_rl_engineer', title: 'RL Engineer', team: 'Model', department: 'operations', published: false },
  { key: 'operations_model_optimization_engineer', title: 'Model Optimization Engineer', team: 'Model', department: 'operations', published: false },
];
