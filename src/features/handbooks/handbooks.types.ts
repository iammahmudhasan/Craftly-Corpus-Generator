export type HandbookLang = 'bn' | 'en';

/** One position's book: what the work is (the handbook) and how to learn it (the learning book). */
export interface HandbookEntry {
  /** The position key in org_positions; a planned position may not exist there yet. */
  key: string;
  title: string;
  /** The team inside the department, as the SOP names it. */
  team: string;
  /** null: the Chairman, the board, the CEO and a plain Member belong to no department. */
  department: 'operations' | 'human_resources' | 'marketing' | 'public_relations' | 'finance' | 'engineering_research' | null;
  /** Only the Chairman and the CEOs see a draft. */
  published: boolean;
}

export type Inline = { kind: 'text' | 'bold' | 'code'; text: string } | { kind: 'link'; text: string; href: string };

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'para'; parts: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'table'; rows: Inline[][][] }
  | { kind: 'quote'; parts: Inline[] };

export interface HandbookPart {
  title: string;
  blocks: Block[];
}

export interface Handbook {
  title: string;
  updated: string;
  parts: HandbookPart[];
}

/** A change made on the website; `body: null` means back to the file of the website. */
export interface HandbookChange {
  id: number;
  body: string | null;
  saved_at: string;
}

export interface HandbookVersion extends HandbookChange {
  saved_by: string | null;
}

/** The text of a book as it is now, and what it was made from. */
export interface HandbookSource {
  text: string;
  /** The version an editor starts from; 0 when nobody has changed the file. */
  seen: number;
  savedAt: string | null;
}

export interface MyPosition {
  key: string;
  title: string;
  department: string | null;
  intern: boolean;
  side_key: string | null;
  /** The area of work in each of them, by its English name (docs/decisions/0088). */
  area?: string | null;
  side_area?: string | null;
  /** Whether the position, or the internship, is divided into areas of work. */
  has_areas?: boolean;
  side_has_areas?: boolean;
}
