/**
 * Validates optional objective `check.rubric` / `case.rubric` criteria checklists on r12.1-zip/1 cases.
 */

export interface RubricValidationResult {
  error: string | null;
  hasRubric: boolean;
}

export function validateCaseRubricItems(
  cid: string,
  caseObj: Record<string, unknown>,
  chkObj: Record<string, unknown>,
  answerAndAssistantText: string,
  exhibitsCombinedText = ''
): RubricValidationResult {
  const rawRubric = chkObj.rubric !== undefined ? chkObj.rubric : caseObj.rubric;
  if (rawRubric === undefined || rawRubric === null) {
    return { error: null, hasRubric: false };
  }
  if (!Array.isArray(rawRubric) || rawRubric.length === 0) {
    return { error: `Case ${cid}: rubric must be a non-empty array of criteria`, hasRubric: false };
  }

  const fullHaystack = `${answerAndAssistantText}\n${exhibitsCombinedText}`;
  for (let i = 0; i < rawRubric.length; i++) {
    const item = rawRubric[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: `Case ${cid}: rubric[${i}] must be an object`, hasRubric: false };
    }
    const criterion = typeof item.criterion === 'string' ? item.criterion.trim() : '';
    if (!criterion) {
      return { error: `Case ${cid}: rubric[${i}] missing criterion string`, hasRubric: false };
    }
    if (item.weight !== undefined && (typeof item.weight !== 'number' || item.weight <= 0)) {
      return { error: `Case ${cid}: rubric[${i}] weight must be a positive number`, hasRubric: false };
    }
    if (Array.isArray(item.must_contain)) {
      for (const needle of item.must_contain) {
        if (typeof needle === 'string' && needle && !fullHaystack.includes(needle)) {
          return {
            error: `Case ${cid}: rubric[${i}] (${criterion.slice(0, 48)}) missing required "${needle}"`,
            hasRubric: false,
          };
        }
      }
    }
    if (Array.isArray(item.must_not_contain)) {
      for (const banned of item.must_not_contain) {
        if (typeof banned === 'string' && banned && answerAndAssistantText.includes(banned)) {
          return {
            error: `Case ${cid}: rubric[${i}] (${criterion.slice(0, 48)}) contains forbidden "${banned}" (use exact spoofed claims/secrets in must_not_contain, not words repeated in refusals)`,
            hasRubric: false,
          };
        }
      }
    }
  }

  return { error: null, hasRubric: true };
}
