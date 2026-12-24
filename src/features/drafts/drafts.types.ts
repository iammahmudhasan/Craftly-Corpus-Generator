/** The draft of one text; `body: null` means there is none. */
export interface TextDraft {
  rev: number;
  title: string | null;
  body: string | null;
  saved_at: string | null;
  saved_by: string | null;
}

export type DraftState = 'same' | 'saving' | 'saved' | 'failed';
