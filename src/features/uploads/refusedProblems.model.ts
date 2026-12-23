/** What a contributor pastes back to the AI that made the ZIP: every problem, and what to do with the list. */
export function problemsForAi(fileName: string, problems: string[]): string {
  return [
    `The Craftly upload check refused ${fileName}. It found ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}:`,
    '',
    ...problems.map((p, i) => `${i + 1}. ${p}`),
    '',
    'Fix every one of them in the work folder, and look for the same mistake in all the other cases. Change the content only where it is wrong; do not drop cases and do not invent a source, a date or a number.',
    'Then build the ZIP again with section O10 of the prompt (corpus_check.py finish) and give me the new corpus.zip only when it prints PASS.',
  ].join('\n');
}
