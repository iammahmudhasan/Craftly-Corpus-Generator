import type { Subject } from './subjects.types';

/** The subject that needs somebody most comes first: fewest people, then fewest archives, then the usual order. */
export const neediestFirst = (subjects: readonly Subject[]): Subject[] =>
  subjects
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.people.length - b.s.people.length || a.s.archives - b.s.archives || a.i - b.i)
    .map(({ s }) => s);

/** What a member pastes into the AI chat beside the prompt; the prompt knows a line that starts with "Subject:". */
export const subjectLine = (s: Subject): string => `Subject: ${s.name} (${s.name_bn}). It covers: ${s.covers}.`;

export const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
