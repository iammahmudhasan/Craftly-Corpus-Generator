import { MAX_IDENTITY_FILE_BYTES } from './conduct.constants';

export type ConductBlock = { kind: 'heading' | 'item' | 'text'; text: string };

/** "## " starts a heading, "- " a point; every other line is a paragraph. */
export function parseConductText(body: string): ConductBlock[] {
  return body
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (line.startsWith('## ')) return { kind: 'heading', text: line.slice(3).trim() };
      if (line.startsWith('- ')) return { kind: 'item', text: line.slice(2).trim() };
      return { kind: 'text', text: line };
    });
}

/** Why this file cannot be used as an identity document, or null. */
export function identityFileProblem(file: { type: string; size: number }): string | null {
  if (!/^(image\/|application\/pdf$)/.test(file.type)) return 'Use a photo or a PDF.';
  if (file.type === 'application/pdf' && file.size > MAX_IDENTITY_FILE_BYTES) return 'The PDF is over 10 MB.';
  return null;
}

/** The first thing still missing before the member can sign, or null. */
export function missingForSignature(form: {
  agreed: boolean;
  knowsConsequence: boolean;
  legalName: string;
  needsIdentity: boolean;
  idKind: string | null;
  idFileCount: number;
  hasSignature: boolean;
}): string | null {
  if (form.legalName.trim().length < 3) return 'Write your full name as it is on your document.';
  if (form.needsIdentity && !form.idKind) return 'Choose which document you are giving.';
  if (form.needsIdentity && form.idFileCount === 0) return 'Add a photo or PDF of the document.';
  if (!form.hasSignature) return 'Draw your signature in the box.';
  if (!form.agreed) return 'Tick the first box to say you will follow all of this.';
  if (!form.knowsConsequence) return 'Tick the second box to say you know what breaking it can mean.';
  return null;
}

export interface ConductPart {
  /** Used as the anchor of the part on the page. */
  id: string;
  /** "4" in "4. Confidentiality"; null when the heading has no number. */
  number: string | null;
  title: string;
  blocks: ConductBlock[];
}

/** The text as the reading page shows it: what stands before the first heading, then one part per heading. */
export function conductParts(body: string): { intro: ConductBlock[]; parts: ConductPart[] } {
  const intro: ConductBlock[] = [];
  const parts: ConductPart[] = [];
  for (const block of parseConductText(body)) {
    if (block.kind === 'heading') {
      const m = /^(\d+)[.)]\s+(.+)$/.exec(block.text);
      parts.push({ id: `conduct-part-${parts.length + 1}`, number: m?.[1] ?? null, title: m?.[2] ?? block.text, blocks: [] });
    } else (parts[parts.length - 1]?.blocks ?? intro).push(block);
  }
  return { intro, parts };
}

/** At 200 words a minute, the pace of someone reading a contract. */
export function readingMinutes(body: string): number {
  return Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200));
}
