/** What every contributor does after a prompt update, whatever changed. */
export const PROMPT_UPDATE_STEPS: readonly string[] = [
  'Download the new prompt and stop using any older copy.',
  'Run the prompt’s pre_zip_hard_gate() before zipping. Upload only when every check passes.',
  'Compute every number in an answer — totals, differences, percentages — with calc or python.run, never by hand.',
  'Build long exhibits from real openly licensed text or build_long_dossier(), not repeated sentences.',
  'Never include real phone numbers, emails or national ID numbers; use fictional placeholders.',
  'Regenerate previously failed batches with the new prompt. If an upload times out, press “Retry Failed” without changing the ZIP.',
];

/** Served next to the prompt; maintained by scripts/prompt-release.mjs (prompt-release workflow). */
export const PROMPT_CHANGELOG_URL = '/prompt-changelog.json';
export const CHANGELOG_REFRESH_MS = 5 * 60 * 1000;
