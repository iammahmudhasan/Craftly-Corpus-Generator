import taskCheckHints from '../../../static-suite/task_check_hints.json';

/** Same limit the server applies to a craftly-task/1 package. */
export const MAX_TASK_PACKAGE_BYTES = 5 * 1024 * 1024;
export const TASK_DAILY_LIMIT = 300;
export const TASK_GENERATOR_PROMPT_PATH = '/Craftly-Task-Generator-Prompt.md';

/** Plain-language fix for each validator check id; shared with static-suite/task_check.py. */
export const TASK_CHECK_HINTS: Record<string, string> = taskCheckHints;

export const TASK_STATUS_LABELS: Record<string, string> = {
  pending: 'Waiting',
  validating: 'Checking',
  accepted: 'Accepted',
  rejected: 'Needs a fix',
};

export const TASK_UPLOAD_ERRORS: Record<string, string> = {
  invalid_package: 'The ZIP is not a valid craftly-task/1 package.',
  package_too_large: 'The package is larger than 5 MB.',
  task_id_taken: 'This task_id belongs to someone else. Use your own prefix, e.g. ct-yourname-0001.',
  duplicate_package: 'This exact package was already uploaded.',
  daily_limit: `You reached ${TASK_DAILY_LIMIT} task uploads in 24 hours. Try again tomorrow.`,
  storage_failed: 'Storage is busy. Try again in a minute.',
};
