/** What every contributor does after a prompt update, whatever changed. */
export const PROMPT_UPDATE_STEPS: readonly string[] = [
  'Download the new prompt and stop using any older copy.',
  'Read section R9 near the top: the targets for the next batch, the two new upload rules and how to write tools.chain, documents.read and output.structured cases.',
  'Copy the shape of the example batch in section O9 (end of the prompt): same fields, same values, new conversations and pages.',
  'Compute every number in an answer — totals, differences, percentages — with calc or python.run, never by hand.',
  'Use real, openly licensed pages saved as .txt, with no personal email addresses and no repeated filler.',
  'Add the review record only after a person has checked the case, then run intake_check.py and upload only when it prints READY.',
  'Regenerate previously failed batches with the new prompt. If an upload times out, press “Retry Failed” without changing the ZIP.',
];

/** Served next to the prompt; maintained by scripts/prompt-release.mjs (prompt-release workflow). */
export const PROMPT_CHANGELOG_URL = '/prompt-changelog.json';
export const CHANGELOG_REFRESH_MS = 5 * 60 * 1000;
