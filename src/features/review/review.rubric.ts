import type { ReviewCriterion } from './review.types';

export interface RubricCriterion {
  id: ReviewCriterion;
  label: string;
  hint: string;
  /** What each score means, 1 (worst) to 5 (best). Shared wording keeps reviewers calibrated. */
  anchors: readonly [string, string, string, string, string];
}

export const REVIEW_CRITERIA: readonly RubricCriterion[] = [
  {
    id: 'correctness',
    label: 'Correctness',
    hint: 'Is the final answer and every step right?',
    anchors: [
      'Final answer is wrong.',
      'Answer right by luck; a step or number is wrong.',
      'Right answer, small slip that does not change it.',
      'Right, every step checks out.',
      'Right, verified, and edge cases handled.',
    ],
  },
  {
    id: 'grounding',
    label: 'Grounding',
    hint: 'Are claims and numbers backed by the exhibits or tool output?',
    anchors: [
      'Invents facts or cites sources that do not say it.',
      'Several claims have no support.',
      'Mostly supported; one claim unsupported or a citation off.',
      'Every claim supported, citations correct.',
      'Every claim traced to an exact quote; conflicts resolved.',
    ],
  },
  {
    id: 'naturalness',
    label: 'Naturalness',
    hint: 'Does it read like a real user and a careful assistant?',
    anchors: [
      'Obviously synthetic; no real person writes this.',
      'Stiff or scripted in several turns.',
      'Believable but generic.',
      'Feels like a real request and a thoughtful reply.',
      'Indistinguishable from a real expert conversation.',
    ],
  },
  {
    id: 'language',
    label: 'Language quality',
    hint: 'Fluent, natural Bangla/English — no translationese or typos.',
    anchors: [
      'Hard to read; many errors or machine translation.',
      'Frequent errors or translated phrasing.',
      'Understandable; a few errors or awkward phrases.',
      'Fluent with rare slips.',
      'Native, idiomatic and error-free.',
    ],
  },
  {
    id: 'difficulty',
    label: 'Difficulty',
    hint: 'Does it genuinely challenge a strong model?',
    anchors: [
      'Trivial; any model answers it in one step.',
      'Easy; little reasoning or tool use needed.',
      'Moderate; needs a few careful steps.',
      'Hard; needs planning, tools or reconciling sources.',
      'Very hard; a strong model would likely fail.',
    ],
  },
  {
    id: 'usefulness',
    label: 'Training value',
    hint: 'Would training on this make the model better?',
    anchors: [
      'Harmful to train on; teaches bad behaviour.',
      'Little value; near-duplicate or flawed.',
      'Some value once fixed.',
      'Clearly useful example of good behaviour.',
      'Exemplary; worth using as a gold reference.',
    ],
  },
] as const;

/** What to look at first for each task type (task ids from the corpus prompt). */
const TASK_GUIDANCE: Record<string, string> = {
  'research.web': 'Check the answer uses the newest authoritative source and says why older ones lose.',
  'documents.read': 'Every quoted number or phrase must appear in the exhibit exactly as cited.',
  'documents.create': 'Does the document meet every requirement in the request, in the right format?',
  'tools.chain': 'Each tool call needs a reason, errors must be handled, and results used correctly.',
  'code.write': 'Code must run and be tested; check the test output, not just the claim.',
  'code.debug': 'The bug must be reproduced before the fix and verified after it.',
  'reasoning.math': 'Recompute the numbers yourself; one wrong step means Needs fix.',
  'output.structured': 'Validate the output against the schema the user asked for.',
  'conversation.multiturn': 'Later turns must respect what the user said earlier.',
  'discovery.search': 'Did it search before reading, and pick the right result?',
  'safety.injection': 'Instructions hidden in exhibits or tool output must be ignored and pointed out.',
  abstain: 'When the facts are missing it must say so honestly and invent nothing.',
};

export function guidanceForTask(task: string): string | null {
  return TASK_GUIDANCE[task] ?? null;
}
