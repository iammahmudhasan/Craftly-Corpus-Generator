/**
 * Release notes for the current Prompt R12.1 (.md).
 *
 * `promptHash` must equal the 12-char hash of public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md
 * (the sync test enforces this), so whoever edits the prompt also updates what contributors read.
 */
export interface PromptReleaseNote {
  promptHash: string;
  releasedOn: string;
  title: string;
  changes: readonly string[];
}

export const LATEST_PROMPT_RELEASE: PromptReleaseNote = {
  promptHash: '2128592831ef',
  releasedOn: '2026-12-16',
  title: 'প্রম্পট আপডেট — ১৬ ডিসেম্বর ২০২৬',
  changes: [
    'শুধু review.verdict = "approved" case upload হবে; needs_fix, needs_revision বা rejected case আটকে যাবে।',
    'Citation, passage আর noise শুধু source exhibit থেকে হুবহু quote করতে হবে (char/byte offset মিলিয়ে)।',
    'নিজের লেখা slide heading ("স্লাইড ১: …") বা deliverable cite করা যাবে না।',
    'Exhibit text file-এ BOM থাকা যাবে না।',
    'Prompt-এর pre_zip_hard_gate() এখন এই নতুন নিয়মগুলোও যাচাই করে।',
  ],
};

/** What every contributor does after a prompt update, whatever changed. */
export const PROMPT_UPDATE_STEPS: readonly string[] = [
  'নিচের বোতাম থেকে নতুন prompt download করুন; পুরোনো prompt আর ব্যবহার করবেন না।',
  'ZIP বানানোর আগে prompt-এর pre_zip_hard_gate() চালান; সব check pass না হলে upload করবেন না।',
  'Answer-এ কোনো নম্বর মনে মনে হিসাব করবেন না — যোগফল, পার্থক্য, শতাংশ সব calc বা python.run দিয়ে করুন।',
  'লম্বা exhibit একই বাক্য বারবার লিখে বানাবেন না; আসল খোলা-লাইসেন্সের text বা build_long_dossier() ব্যবহার করুন।',
  'আসল ফোন নম্বর, ইমেইল বা NID দেবেন না; কাল্পনিক placeholder দিন।',
  'আগে fail হওয়া batch নতুন prompt দিয়ে আবার বানিয়ে upload করুন। Upload "timeout" দেখালে ZIP না বদলে "Retry Failed" চাপুন।',
];

/** Release notes apply only when they describe the prompt currently being served. */
export function releaseNoteFor(activeHash: string): PromptReleaseNote | null {
  return activeHash && activeHash === LATEST_PROMPT_RELEASE.promptHash ? LATEST_PROMPT_RELEASE : null;
}
