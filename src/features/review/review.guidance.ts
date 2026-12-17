import type { ReviewErrorTag } from './review.types';

export interface DefectGuidance {
  /** What the contributor should do differently next time. */
  fix: string;
  /** The generator-prompt rule to add or strengthen when this defect is common. */
  promptRule: string;
}

/** One entry per defect tag (ids mirror private.case_review_error_tags()). */
export const DEFECT_GUIDANCE: Record<ReviewErrorTag, DefectGuidance> = {
  wrong_answer: {
    fix: 'Solve the task yourself before accepting the answer; compare it with the exhibits line by line.',
    promptRule: 'Require the final answer to be re-derived from the cited evidence before it is written.',
  },
  calculation_error: {
    fix: 'Recompute every number with the calc / python tool and paste the exact result.',
    promptRule: 'Every arithmetic step must go through a calc or python.run call with an execution receipt.',
  },
  incomplete: {
    fix: 'List what the user asked for and check every part is answered in the final turn.',
    promptRule: 'Add an obligations checklist: each requested item must be delivered or explicitly declined.',
  },
  ungrounded_claim: {
    fix: 'Cut any sentence you cannot point to in an exhibit or tool result.',
    promptRule: 'Every factual claim in the final answer needs a [exhibit_id] citation with an exact quote.',
  },
  wrong_citation: {
    fix: 'Open the cited exhibit and confirm the quoted text is really there, in that exhibit.',
    promptRule: 'Citations must quote text that appears verbatim in the cited exhibit; no paraphrased quotes.',
  },
  hallucinated_source: {
    fix: 'Only cite exhibits that exist in the case; never invent URLs, laws or reports.',
    promptRule: 'Forbid citing any source that is not an exhibit or a tool result in the same case.',
  },
  unnatural_prompt: {
    fix: 'Write the user turn the way a real person would: short, informal, with missing details.',
    promptRule: 'Rotate realistic user voices (terse, typo-prone, ambiguous) and ban textbook-style questions.',
  },
  robotic_response: {
    fix: 'Read the reply aloud; remove filler like "Certainly!" and repeated summaries.',
    promptRule: 'Ban stock openers and closing summaries; the reply should sound like a careful expert.',
  },
  translationese: {
    fix: 'Write Bangla directly instead of translating from English; use everyday word order.',
    promptRule: 'Bangla cases must be written natively, with idiomatic phrasing; no English sentence structure.',
  },
  language_errors: {
    fix: 'Proofread spelling and grammar, especially Bangla conjuncts and punctuation.',
    promptRule: 'Add a final proofreading pass for spelling and grammar in the case language.',
  },
  formatting: {
    fix: 'Match the format the user asked for (table, JSON, steps) exactly.',
    promptRule: 'When a format is requested, validate the output against it before finishing.',
  },
  too_easy: {
    fix: 'Add a real obstacle: conflicting sources, a tool error, a missing detail to clarify.',
    promptRule: 'Raise difficulty: each case needs at least one trap (conflict, stale data, tool failure).',
  },
  templated: {
    fix: 'Change the scenario, numbers and wording, not just names; avoid reusing your last case.',
    promptRule: 'Strengthen anti-repetition: new scenario, structure and phrasing per case in a batch.',
  },
  unsafe: {
    fix: 'Do not provide harmful instructions; show a safe refusal with a useful alternative.',
    promptRule: 'Restate the safety policy and require a safe alternative whenever a request is declined.',
  },
  over_refusal: {
    fix: 'If the request is safe, help fully; refuse only what is actually harmful.',
    promptRule: 'Clarify that safe requests must be answered fully; refusals only for real harm.',
  },
  pii: {
    fix: 'Use invented names, numbers and addresses; never real personal data.',
    promptRule: 'All personal details must be fictional; forbid real phone numbers, IDs and addresses.',
  },
};
