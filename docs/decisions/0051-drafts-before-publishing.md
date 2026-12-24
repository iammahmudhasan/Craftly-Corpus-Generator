# 0051: Drafts before publishing

Date: 24 December 2026

- A handbook and the Code of Conduct are written as a draft and published when they are ready. Members see nothing of a draft.
- Before this the Code of Conduct editor kept the text only in the open page: leaving the page lost it. Handbook edits went live at once.
- One draft per text (`public.text_drafts`, migration `text_drafts`), shared by the Chairman and the CEOs, readable by nobody else.
  It saves itself about a second after the last key press and when the editor closes; it can be continued on another device.
- A save names the revision it started from. When another device was faster it is refused, so nothing is overwritten unnoticed.
- Publishing empties the draft in the same transaction (triggers on `handbook_versions` and `conduct_versions`).
- A handbook draft holds the whole book of one language, so publishing puts both parts out; the editor says which parts changed.
- `src/features/drafts/` (`useTextDraft`) is the one way to do this. The next text a CEO publishes uses it too; its name is added to
  the CHECK of `text_drafts.doc` and its table gets the trigger.
- `CONDUCT_DRAFT` in the code is only what the editor opens with when no draft was saved. A draft that must stay private is not written there.
