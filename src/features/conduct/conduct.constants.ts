import type { IdentityKind } from './conduct.types';

export const IDENTITY_KINDS: readonly { id: IdentityKind; label: string }[] = [
  { id: 'national_id', label: 'National ID (NID)' },
  { id: 'passport', label: 'Passport' },
  { id: 'birth_certificate', label: 'Birth certificate' },
  { id: 'student_id', label: 'Student ID or certificate' },
  { id: 'other', label: 'Other document with your name' },
];

export const MAX_IDENTITY_FILES = 3;
export const MAX_IDENTITY_FILE_BYTES = 10 * 1024 * 1024;

export const CONDUCT_TITLE = 'Craftly Code of Conduct';

/** The text the editor opens with before anything is published. It binds nobody until the CEO publishes it. */
export const CONDUCT_DRAFT = `This is an agreement between you and Craftly. Read all of it. By signing at the end you accept every point.

## 1. Your work
- Do the work of your position honestly and on time. If you cannot meet a deadline, say so before it passes.
- Submit only work you did yourself, or say clearly who or what helped you.
- Never invent data, results, sources, attendance or reviews.

## 2. Respect
- Treat every member with respect, in the workspace and outside it.
- Harassment, threats, insults, and discrimination by religion, gender, origin or disability are not allowed.
- Messages between men and women stay about work and stay professional.

## 3. Confidentiality
- Company data, datasets, prompts, code, plans and conversations stay inside Craftly.
- Do not share, sell, publish or copy them to personal accounts without written permission.
- This duty continues after you leave Craftly.

## 4. Your account
- Your account is yours alone. Never share your password, sign-in codes, recovery codes or API keys.
- Report a lost device or a suspected break-in on the same day.
- Do not try to see or change data you were not given access to. If you find a weakness, report it.

## 5. Ownership
- Work you make for Craftly in your position belongs to Craftly.
- Do not use other people's work without the right to do so.

## 6. Speaking for Craftly
- Only members whose position includes it may speak to the press, partners or the public for Craftly.
- Tell your lead about any outside work or relationship that conflicts with Craftly's interests.

## 7. Money and gifts
- Never take or offer money, gifts or favours to influence a decision.
- Record company money exactly as it was spent.

## 8. Reporting structure
- You report to the lead of your unit. Take a problem to your lead first, or to the CEO when it concerns your lead.
- Nobody may be punished for an honest report.

## 9. Your identity document
- You give one identity document so Craftly knows who signed. Only the CEO's office can open it, and each opening is recorded.
- It is never shown to other members.

## 10. Breaking this code
- Breaking any point above can end your membership at once. Your access is then closed the same day.
- Points 3 and 5 stay in force after that.`;
