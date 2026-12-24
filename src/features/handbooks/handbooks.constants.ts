import type { HandbookLang } from './handbooks.types';

export const LANGS: { id: HandbookLang; label: string }[] = [
  { id: 'bn', label: 'বাংলা' },
  { id: 'en', label: 'English' },
];

export const WORDS: Record<HandbookLang, { draft: string; download: string; updated: string; none: string; noneText: string; pick: string; edit: string }> = {
  bn: {
    draft: 'খসড়া, শুধু Chairman আর CEO দেখছেন',
    download: 'PDF নামাও',
    updated: 'হালনাগাদ',
    none: 'আপনার পজিশনের handbook এখনো আসেনি',
    noneText: 'লেখা শেষ হলে এখানে আপনার কাজ আর শেখার বই দেখা যাবে।',
    pick: 'পজিশন',
    edit: 'পরিবর্তন করুন',
  },
  en: {
    draft: 'Draft, seen only by the Chairman and the CEOs',
    download: 'Download PDF',
    updated: 'Updated',
    none: 'No handbook for your position yet',
    noneText: 'When it is written, your work and your learning book appear here.',
    pick: 'Position',
    edit: 'Edit',
  },
};

export const EDITOR_WORDS: Record<HandbookLang, Record<'write' | 'look' | 'help' | 'save' | 'saving' | 'cancel' | 'discard' | 'older' | 'original' | 'short' | 'heading' | 'text', string>> = {
  bn: {
    write: 'লেখা',
    look: 'কেমন দেখাবে',
    help: 'শিরোনাম ## দিয়ে, তালিকা - দিয়ে, ধাপ 1. দিয়ে শুরু। মোটা অক্ষর **এভাবে**। টেবিলের ঘর | দিয়ে আলাদা।',
    save: 'সেভ করুন',
    saving: 'সেভ হচ্ছে…',
    cancel: 'বাদ দিন',
    discard: 'লেখা ফেলে দেবেন?',
    older: 'আগের কোনো সংস্করণ আনুন',
    original: 'একদম প্রথম লেখা',
    short: 'লেখাটা খুব ছোট।',
    heading: 'শিরোনাম একটা # দিয়ে শুরু করা যাবে না, ## দিন।',
    text: 'বইয়ের লেখা',
  },
  en: {
    write: 'Write',
    look: 'Preview',
    help: 'Start a heading with ##, a list with -, a step with 1. Bold is **like this**. Table cells are split by |.',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    discard: 'Throw the text away?',
    older: 'Bring back an older version',
    original: 'The very first text',
    short: 'The text is too short.',
    heading: 'A heading cannot start with a single #, use ##.',
    text: 'Text of the book',
  },
};

export const LANG_KEY = 'handbook-lang';
