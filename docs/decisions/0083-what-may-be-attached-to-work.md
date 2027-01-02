# 0083 — What may be attached to work

Status: accepted, January 2027.

Files attached to a member's work are opened by the person who checks it, often a chief or a CEO, on their own computer.
The storage took everything: a program, a script, a page that looks like a sign-in. The type it kept was whatever the
browser of the sender said.

- **A list of what is taken**, not of what is refused: documents, pictures, video, sound, text, source code, design and
  CAD files, and archives. Not on it: programs, scripts that a computer starts on a double click (`.js`, `.bat`, `.ps1`,
  `.lnk`), HTML and SVG, and Office files with macros (also the old `.doc`, `.xls`, `.ppt`). The page says what to do:
  put it in a ZIP.
- **The storage decides**: the insert policy looks at the ending of the stored name, the bucket takes only the listed
  types. The list is `WORK_ATTACHMENT_TYPES` in `workAttachment.model.ts`; a check compares it with the migration.
- The type follows from the ending, never from the browser. What a browser would not simply show is stored as plain bytes,
  so a link to it opens nothing.
- **A download keeps the ending that was stored.** The name shown is the member's own word, kept in the table of the work:
  `report.pdf` could have been saved as `report.exe`.
- A name of more than 120 letters lost its ending on the way; it keeps it now.

It does not look inside: a ZIP can hold anything, and a picture can be something else under that name. Such a file does not
run when it is opened.

The eleven files attached so far are all of a kind on the list.

Checks: `scripts/lib/work-section.checks.mjs`, `scripts/local-staging/work-attachments.sql`.
