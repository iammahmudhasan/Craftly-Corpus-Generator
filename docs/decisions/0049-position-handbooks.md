# 0049: A handbook and a learning book for every position

Date: 24 December 2026

- Every work position gets one book in two parts: the handbook (what the work is, day by day, and what never to do) and
  the learning book (topics from basic to expert, how to learn each, mathematics where it is needed, courses, videos and
  research papers, and what to show at the end of each level).
- Each book is written in Bangla and English: `src/features/handbooks/content/<position key>.bn.md` and `.en.md`. The
  files are part of the website and change through commits, so every change has a history. They are loaded only when
  somebody opens a book.
- `handbooks.index.ts` lists the books and is the one place that says whether a book is a draft. A draft is seen only by
  the Chairman and the CEOs (`department_overview.can_manage`); the Interim CEO publishes it by setting `published`.
- A member sees the published books of the position they hold and of an internship next to it (`my_position` now also
  answers with `intern` and `side_key`, migration `my_position_side`). A chief or head sees every published book of every
  department (0065). The book sits in the Handbook tab of the department page, above the department PDF.
- The Chairman, the Vice Chairman, a Board Director, the CEO and a plain Member belong to no department
  (`department: null`). The Chairman and the CEOs find those books at the end of every department's list; anybody else
  finds their own on the Department page, under the choice of a department.
- The website reads a small part of Markdown (headings, paragraphs, lists, tables, bold, code, links) into React
  elements, never into HTML. Only `http` and `https` links open.
- "Download PDF" prints the whole book through the browser ("Save as PDF"); nothing is sent to a server, so it works the
  same on our own machines (0046).
- A book may be written for a position that does not exist yet; it shows up for members once the position is created
  with the same key.
- Checks in `scripts/lib/handbooks.checks.mjs`: both languages and both parts for every listed position, no file that is
  not listed, safe links, and drafts hidden from members and chiefs.

Changes made on the page, and their older versions: 0050.

Not done yet: a mark that a member has read the book.
