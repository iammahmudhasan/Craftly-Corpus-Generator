/** What every contributor does after a prompt update, whatever changed. */
export const PROMPT_UPDATE_STEPS: readonly string[] = [
  'নিচের বোতাম থেকে নতুন prompt download করুন; পুরোনো prompt আর ব্যবহার করবেন না।',
  'ZIP বানানোর আগে prompt-এর pre_zip_hard_gate() চালান; সব check pass না হলে upload করবেন না।',
  'Answer-এ কোনো নম্বর মনে মনে হিসাব করবেন না — যোগফল, পার্থক্য, শতাংশ সব calc বা python.run দিয়ে করুন।',
  'লম্বা exhibit একই বাক্য বারবার লিখে বানাবেন না; আসল খোলা-লাইসেন্সের text বা build_long_dossier() ব্যবহার করুন।',
  'আসল ফোন নম্বর, ইমেইল বা NID দেবেন না; কাল্পনিক placeholder দিন।',
  'আগে fail হওয়া batch নতুন prompt দিয়ে আবার বানিয়ে upload করুন। Upload "timeout" দেখালে ZIP না বদলে "Retry Failed" চাপুন।',
];

/** Served next to the prompt; maintained by scripts/prompt-release.mjs (prompt-release workflow). */
export const PROMPT_CHANGELOG_URL = '/prompt-changelog.json';
export const CHANGELOG_REFRESH_MS = 5 * 60 * 1000;
