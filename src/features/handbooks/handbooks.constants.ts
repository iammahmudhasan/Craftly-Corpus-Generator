import type { HandbookLang } from './handbooks.types';

export const LANGS: { id: HandbookLang; label: string }[] = [
  { id: 'bn', label: 'বাংলা' },
  { id: 'en', label: 'English' },
];

export const WORDS: Record<HandbookLang, { draft: string; download: string; updated: string; none: string; noneText: string; pick: string }> = {
  bn: {
    draft: 'খসড়া, শুধু Chairman আর CEO দেখছেন',
    download: 'PDF নামাও',
    updated: 'হালনাগাদ',
    none: 'আপনার পজিশনের handbook এখনো আসেনি',
    noneText: 'লেখা শেষ হলে এখানে আপনার কাজ আর শেখার বই দেখা যাবে।',
    pick: 'পজিশন',
  },
  en: {
    draft: 'Draft, seen only by the Chairman and the CEOs',
    download: 'Download PDF',
    updated: 'Updated',
    none: 'No handbook for your position yet',
    noneText: 'When it is written, your work and your learning book appear here.',
    pick: 'Position',
  },
};

export const LANG_KEY = 'handbook-lang';
