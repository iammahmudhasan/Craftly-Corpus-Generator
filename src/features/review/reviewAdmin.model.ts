/** Plain-language reading of Cohen's kappa (Landis & Koch bands). */
export function describeKappa(kappa: number | null, pairs: number): string {
  if (pairs < 20) return pairs === 0 ? 'No double reviews yet' : `Too few pairs (${pairs}) to judge`;
  if (kappa == null) return 'Not enough variety to compute';
  if (kappa < 0.2) return 'Poor — reviewers disagree';
  if (kappa < 0.4) return 'Fair — recalibrate reviewers';
  if (kappa < 0.6) return 'Moderate';
  if (kappa < 0.8) return 'Good';
  return 'Excellent';
}

/** Share of gold attempts a reviewer passed, or null with no attempts. */
export function goldPassRate(passed: number, attempts: number): number | null {
  return attempts > 0 ? passed / attempts : null;
}
