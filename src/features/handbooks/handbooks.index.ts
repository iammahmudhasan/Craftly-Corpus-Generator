import type { HandbookEntry } from './handbooks.types';

/**
 * Every position that has a book, in the order of the SOP. Each needs content/<key>.bn.md and
 * content/<key>.en.md. A book is published when the Interim CEO has read it (docs/decisions/0049).
 */
export const HANDBOOKS: HandbookEntry[] = [
  { key: 'operations_bangla_language_data_specialist', title: 'Bangla Language Data Specialist', team: 'Data', department: 'operations', published: true },
  { key: 'operations_data_quality_reviewer', title: 'Data Quality Reviewer', team: 'Data', department: 'operations', published: true },
  { key: 'operations_subject_matter_expert', title: 'Subject Matter Expert', team: 'Data', department: 'operations', published: true },
  { key: 'operations_ai_evaluation_engineer', title: 'AI Evaluation Engineer', team: 'Data', department: 'operations', published: true },
  { key: 'operations_data_engineer', title: 'Data Engineer', team: 'Data', department: 'operations', published: true },
  { key: 'operations_pre_training_engineer', title: 'Pre-training Engineer', team: 'Model', department: 'operations', published: true },
  { key: 'operations_supervised_fine_tuning_engineer', title: 'Supervised Fine-Tuning Engineer', team: 'Model', department: 'operations', published: true },
  { key: 'operations_inference_serving_engineer', title: 'Inference & Serving Engineer', team: 'Model', department: 'operations', published: true },
  { key: 'operations_rl_engineer', title: 'RL Engineer', team: 'Model', department: 'operations', published: true },
  { key: 'operations_model_optimization_engineer', title: 'Model Optimization Engineer', team: 'Model', department: 'operations', published: true },
  { key: 'operations_research_scientist', title: 'Research Scientist', team: 'Research Lab', department: 'operations', published: false },
  { key: 'operations_rl_researcher', title: 'RL Researcher', team: 'Research Lab', department: 'operations', published: false },
  { key: 'operations_algorithms_optimization_researcher', title: 'Algorithms & Optimization Researcher', team: 'Research Lab', department: 'operations', published: false },
  { key: 'operations_distributed_computing_researcher', title: 'Distributed Computing Researcher', team: 'Research Lab', department: 'operations', published: false },
  { key: 'operations_benchmark_evaluation_researcher', title: 'Benchmark & Evaluation Researcher', team: 'Research Lab', department: 'operations', published: false },
  { key: 'operations_backend_engineer', title: 'Backend Engineer', team: 'Software Engineer', department: 'operations', published: false },
  { key: 'operations_frontend_engineer', title: 'Frontend Engineer', team: 'Software Engineer', department: 'operations', published: false },
  { key: 'operations_desktop_app_engineer', title: 'Desktop App Engineer', team: 'Software Engineer', department: 'operations', published: false },
  { key: 'operations_devops_infrastructure_engineer', title: 'DevOps & Infrastructure Engineer', team: 'Software Engineer', department: 'operations', published: false },
  { key: 'operations_distributed_systems_engineer', title: 'Distributed Systems Engineer', team: 'Software Engineer', department: 'operations', published: false },
  { key: 'operations_security_engineer', title: 'Security Engineer', team: 'Software Engineer', department: 'operations', published: false },
  { key: 'operations_ai_agent_engineer', title: 'AI Agent Engineer', team: 'AI Engineer', department: 'operations', published: false },
  { key: 'operations_llm_application_engineer', title: 'LLM Application Engineer', team: 'AI Engineer', department: 'operations', published: false },
  { key: 'operations_data_analyst', title: 'Data Analyst', team: 'Data Scientist', department: 'operations', published: false },
  { key: 'operations_research_engineer', title: 'Research Engineer', team: 'Research Lab', department: 'operations', published: false },
];
