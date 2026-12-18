/** Same limit the server applies to a craftly-task/1 package. */
export const MAX_TASK_PACKAGE_BYTES = 5 * 1024 * 1024;
export const TASK_DAILY_LIMIT = 300;
export const TASK_GENERATOR_PROMPT_PATH = '/Craftly-Task-Generator-Prompt.md';

/** Plain-language fix for each validator check id (static-suite/task_validate.py). */
export const TASK_CHECK_HINTS: Record<string, string> = {
  V0: 'The package could not be read. Check task.json against craftly-task/1: format, task_id (ct-yourname-0001), kind, runtime, statement, tests lists, and that repo/, fix.patch and tests/ are present.',
  V1: 'A fail_to_pass test already passes on the broken repo/. The bug is not real for that test: make the test exercise the bug, or move it to pass_to_pass.',
  V2: 'A pass_to_pass test fails on the broken repo/. These tests must pass before the fix: fix the test or move it to fail_to_pass.',
  V3: 'The reference fix does not apply cleanly or does not make every listed test pass. Regenerate fix.patch with diff -u against the exact repo/ files and run the tests with the fix.',
  V4: 'The fix touches protected paths (tests, task.json or hidden files). The fix may change only source files under repo/.',
  V5: 'The tests still pass when the fixed functions are stubbed out. Add assertions that check real behaviour and return values, not just that code runs.',
  V6: 'No hidden test is in fail_to_pass. At least one hidden test must fail before the fix, so an agent cannot just read the answer from the visible tests.',
  V7: 'The hidden tests are near copies of the visible ones. Write hidden tests with different inputs and edge cases.',
  V8: 'Tier comes from repo size. Bigger, multi-file repos get a higher tier.',
  V9: 'Licence or origin is missing. Use original code you wrote or code with a permissive licence and state it in origin.',
  V11: 'The same task (same repo and fix) already exists. Make a new bug or a different repo.',
  D: 'The tests give different results over three runs. Remove randomness, time, network and ordering dependencies from the tests.',
  R: 'The sandbox could not run the tests. Use only the standard library, keep each test fast and avoid infinite loops.',
};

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
