# 0050: The CEOs change a handbook on the website

Date: 24 December 2026

- All 83 books of 0049 are published. The Chairman and the CEOs correct them from the Handbook tab: **Edit** opens one part
  (handbook or learning book) of one language, with a preview before saving.
- The files under `src/features/handbooks/content/` stay the first version. A change is a row of `public.handbook_versions`
  (migration `handbook_versions`), and the newest row is what everybody reads. A later change of the file does not show while a
  row stands on top of it.
- Every save is a new row; nothing is changed or deleted. The editor offers the last 20 versions and the very first text.
- Only `save_handbook` writes, and only for the Chairman and the CEOs with a two-step session. `handbook_change` answers for the
  reader's own position and internship, for a chief's or head's department, and for the Chairman and the CEOs. The table itself is
  closed to everybody.
- Two people at once: a save names the version it started from and is refused when a newer one exists.
- While a text is unsaved the page does not reload itself for a new version of the website.
- Bangla and English are separate texts. Changing one does not change the other.
