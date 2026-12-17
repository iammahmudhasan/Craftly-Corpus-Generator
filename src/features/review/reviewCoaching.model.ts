import { EXEMPLAR_EXHIBIT_CHARS } from './review.constants';
import { DEFECT_GUIDANCE, type DefectGuidance } from './review.guidance';
import type { ReviewCase, ReviewErrorTag } from './review.types';
import type { DefectTrends } from './reviewCoaching.types';

/** Snapshot for an exemplar: exhibits are cut to keep the row small (the database caps it at 400 KB). */
export function exemplarContent(c: ReviewCase): ReviewCase {
  return {
    ...c,
    selfReportedVerdict: null,
    exhibits: c.exhibits.map((e) => ({
      ...e,
      text: e.text == null ? null : e.text.length > EXEMPLAR_EXHIBIT_CHARS ? `${e.text.slice(0, EXEMPLAR_EXHIBIT_CHARS)}…` : e.text,
    })),
  };
}

/** Reads an exemplar snapshot defensively (older or partial rows still render). */
export function readExemplarContent(raw: unknown): ReviewCase {
  const c = (raw ?? {}) as Partial<ReviewCase>;
  return {
    caseId: String(c.caseId ?? ''),
    task: String(c.task ?? 'unknown'),
    language: String(c.language ?? '—'),
    difficulty: String(c.difficulty ?? '—'),
    messages: Array.isArray(c.messages) ? c.messages.map((m) => ({ role: m.role, content: m.content ?? '', toolCalls: m.toolCalls ?? [] })) : [],
    exhibits: Array.isArray(c.exhibits) ? c.exhibits : [],
    answer: c.answer ?? null,
    selfReportedVerdict: null,
  };
}

export interface FocusArea extends DefectGuidance {
  tag: ReviewErrorTag;
  count: number;
}

/** The contributor's most common defects with how to avoid them. */
export function focusAreas(topTags: readonly { tag: ReviewErrorTag; count: number }[]): FocusArea[] {
  return topTags.filter((t) => DEFECT_GUIDANCE[t.tag]).map((t) => ({ ...t, ...DEFECT_GUIDANCE[t.tag] }));
}

export function defectRate(defective: number, reviewed: number): number | null {
  return reviewed > 0 ? defective / reviewed : null;
}

/** Change in defect rate between the last two weeks that have reviews (null if fewer than two). */
export function weeklyRateChange(weeks: DefectTrends['weeks']): number | null {
  const withData = weeks.filter((w) => w.reviewed > 0);
  if (withData.length < 2) return null;
  const [prev, last] = withData.slice(-2);
  return last.defective / last.reviewed - prev.defective / prev.reviewed;
}

/** Distinct tasks in an exemplar list, in first-seen order. */
export function exemplarTasks(list: readonly { task: string }[]): string[] {
  return [...new Set(list.map((e) => e.task))];
}
