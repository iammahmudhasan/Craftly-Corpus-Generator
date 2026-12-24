import type { HandbookLang } from './handbooks.types';

export const LANGS: { id: HandbookLang; label: string }[] = [
  { id: 'bn', label: 'বাংলা' },
  { id: 'en', label: 'English' },
];

export const WORDS: Record<HandbookLang, { draft: string; download: string; updated: string; none: string; noneText: string; pick: string; edit: string; waiting: string; resume: string }> = {
  bn: {
    draft: 'খসড়া, শুধু Chairman আর CEO দেখছেন',
    download: 'PDF নামাও',
    updated: 'হালনাগাদ',
    none: 'আপনার পজিশনের handbook এখনো আসেনি',
    noneText: 'লেখা শেষ হলে এখানে আপনার কাজ আর শেখার বই দেখা যাবে।',
    pick: 'পজিশন',
    edit: 'পরিবর্তন করুন',
    waiting: 'এই বইয়ের একটা খসড়া আছে, এখনো প্রকাশ হয়নি। নিচে প্রকাশিত লেখাটা দেখছেন।',
    resume: 'খসড়া খুলুন',
  },
  en: {
    draft: 'Draft, seen only by the Chairman and the CEOs',
    download: 'Download PDF',
    updated: 'Updated',
    none: 'No handbook for your position yet',
    noneText: 'When it is written, your work and your learning book appear here.',
    pick: 'Position',
    edit: 'Edit',
    waiting: 'This book has a draft that is not published. Below is the published text.',
    resume: 'Open the draft',
  },
};

export const EDITOR_WORDS: Record<HandbookLang, Record<'write' | 'look' | 'help' | 'publish' | 'publishAsk' | 'notYet' | 'close' | 'discard' | 'discardAsk' | 'saving' | 'saved' | 'failed' | 'same' | 'changed' | 'older' | 'original' | 'short' | 'text', string>> = {
  bn: {
    write: 'লেখা',
    look: 'কেমন দেখাবে',
    help: 'শিরোনাম ## দিয়ে, তালিকা - দিয়ে, ধাপ 1. দিয়ে শুরু। মোটা অক্ষর **এভাবে**। টেবিলের ঘর | দিয়ে আলাদা।',
    publish: 'প্রকাশ করুন',
    publishAsk: 'প্রকাশ করলে মেম্বাররা এখন থেকে এই লেখাটাই পড়বেন। আগের লেখাটা থেকে যাবে, পরে ফিরিয়ে আনা যাবে।',
    notYet: 'এখন না',
    close: 'বন্ধ করুন',
    discard: 'খসড়া ফেলে দিন',
    discardAsk: 'সত্যিই ফেলে দেবেন?',
    saving: 'খসড়া সেভ হচ্ছে…',
    saved: 'খসড়া সেভ হয়েছে। মেম্বাররা এখনো আগের লেখাটাই দেখছেন।',
    failed: 'খসড়া সেভ হয়নি',
    same: 'লিখলে খসড়া নিজে থেকেই সেভ হবে। প্রকাশ না করা পর্যন্ত মেম্বাররা দেখবেন না।',
    changed: 'খসড়ায় বদলেছে:',
    older: 'আগের কোনো সংস্করণ আনুন',
    original: 'একদম প্রথম লেখা',
    short: 'লেখাটা খুব ছোট।',
    text: 'বইয়ের লেখা',
  },
  en: {
    write: 'Write',
    look: 'Preview',
    help: 'Start a heading with ##, a list with -, a step with 1. Bold is **like this**. Table cells are split by |.',
    publish: 'Publish',
    publishAsk: 'Members will read this text from now on. The text before it is kept and can be brought back.',
    notYet: 'Not yet',
    close: 'Close',
    discard: 'Throw the draft away',
    discardAsk: 'Really throw it away?',
    saving: 'Saving the draft…',
    saved: 'Draft saved. Members still read the text from before.',
    failed: 'The draft is not saved',
    same: 'The draft saves itself while you write. Members see nothing until you publish.',
    changed: 'Changed in the draft:',
    older: 'Bring back an older version',
    original: 'The very first text',
    short: 'The text is too short.',
    text: 'Text of the book',
  },
};

export const LANG_KEY = 'handbook-lang';
