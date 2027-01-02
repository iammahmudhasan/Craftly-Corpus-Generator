import type { HandbookLang } from './handbooks.types';

export const LANGS: { id: HandbookLang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'bn', label: 'Bangla' },
];

/** The page speaks English; only the book itself can be read in Bangla. */
export const WORDS = {
  draft: 'Draft, seen only by the Chairman and the CEOs',
  download: 'Download PDF',
  updated: 'Updated',
  none: 'No handbook for your position yet',
  noneText: 'When it is written, your work and your learning book appear here.',
  pick: 'Position',
  edit: 'Edit',
  waiting: 'This book has a draft that is not published. Below is the published text.',
  resume: 'Open the draft',
  yourWork: 'Your area of work',
  workNotChosen: 'Not chosen yet. Ask your chief or head which of the areas below is yours.',
};

export const EDITOR_WORDS = {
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
};

export const LANG_KEY = 'handbook-lang';
