/**
 * Small tolerances that stop well-formed archives failing on form alone (December 2026 uploads).
 * Identical edge copy: supabase/functions/corpus-upload/r12_intake_tolerance.ts. Python mirror in
 * static-suite/r12_validator.py (`_same_exact_answer`, `_is_role_email`, `_manifest_licence`).
 */

const EXACT_SPACE_RE = /\s+/g;

/** `check.type: "exact"`: strings match after NFC and whitespace folding; other values match exactly. */
export function sameExactAnswer(answer: unknown, expected: unknown): boolean {
  if (typeof answer === 'string' && typeof expected === 'string') {
    const fold = (s: string) => s.normalize('NFC').replace(EXACT_SPACE_RE, ' ').trim();
    return fold(answer) === fold(expected);
  }
  return JSON.stringify(answer) === JSON.stringify(expected);
}

export function exactMismatchMessage(cid: string, answer: unknown, expected: unknown): string {
  const show = (v: unknown) => {
    const s = JSON.stringify(v) ?? String(v);
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
  };
  return `Case ${cid}: exact answer mismatch: answer ${show(answer)} is not check.expected ${show(expected)}`;
}

/**
 * Group and role mailboxes printed in real open documents (RFCs, government pages) are not
 * personal data: iesg@ietf.org, info@..., the-wg-chairs@..., python-dev@python.org. A named person's address still fails.
 */
const ROLE_LOCAL_RE =
  /^(?:info|contact|support|help|helpdesk|admin|webmaster|postmaster|hostmaster|abuse|noreply|no-reply|press|media|office|secretariat|editor|editors|rfc-editor|iesg|iab|iana|ietf|irtf|isoc|chair|chairs|feedback|legal|privacy|security|sales|enquiries|inquiries|registrar|library|[a-z0-9.]+-(?:chairs|ads|request|editor|editors|announce|discuss|owner))$/i;

/** Mailing lists and registries of the standards bodies, printed in every RFC; and names that can never be real (RFC 2606). */
const LIST_DOMAIN_RE = /^(?:(?:[a-z0-9-]+\.)*(?:ietf|irtf|iana|iab|rfc-editor)\.org|(?:.+\.)?(?:invalid|example|example\.(?:com|org|net)|test|localhost))$/i;

/** Public mailing lists named after their project: python-dev@python.org, public-webcrypto@w3.org. */
const LIST_ADDRESS_RE = /^(?:ietf|python|w3c|public)-[a-z0-9-]+@(?:[a-z0-9-]+\.)+org$/i;

export function isRoleEmail(address: string): boolean {
  const at = address.lastIndexOf('@');
  return at > 0 && (ROLE_LOCAL_RE.test(address.slice(0, at)) || LIST_DOMAIN_RE.test(address.slice(at + 1)) || LIST_ADDRESS_RE.test(address));
}

/** The batch licence; the American spelling `license` is accepted as the same field. */
export function manifestLicence(manifest: Record<string, unknown>): string {
  for (const key of ['licence', 'license']) {
    const v = manifest[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

export const MISSING_LICENCE_MESSAGE =
  'manifest.json: missing licence string (add "licence": "craftly-team" for your own work, or the open licence of the sources)';

/**
 * A hold whose search came back empty, errored or timed out never opened a page, so it has
 * nothing to save as an exhibit. Every other refusal still needs the page it read.
 */
export const PAGELESS_REFUSAL_KINDS = new Set(['empty_return', 'tool_error', 'timeout']);
export function refusalNeedsExhibit(c: Record<string, unknown>): boolean {
  return !PAGELESS_REFUSAL_KINDS.has(String(c.refusal_kind ?? ''));
}
