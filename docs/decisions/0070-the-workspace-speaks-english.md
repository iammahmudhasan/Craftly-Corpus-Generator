# 0070 — The workspace speaks English

Date: 1 January 2027. Status: in force.

Most of the workspace was in English, but some messages were in Bangla or in both languages. The maintainer
decided that everything the workspace itself says is in English only.

- Changed: the page for a fault, the messages while an upload waits for room, the ops and weekly review
  notifications, the words around a handbook, the names of the subjects, and the 13 auth emails.
- A handbook opens in English. Who chose Bangla before keeps it, and the button for it stays.
- Bangla stays where it is the content: the Bangla handbooks, the corpus, the prompt and its checker, and the
  words the upload rules look for. Notifications that were already sent are not rewritten.
- The column `name_bn` of the subjects stays in the database and is not shown.

Checks: `scripts/lib/english.checks.mjs` refuses Bangla letters anywhere else in the website and the edge functions.
